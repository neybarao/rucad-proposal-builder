// Gravação no navegador. Cada proposta tem um número de revisão, para que duas abas
// nunca sobrescrevam uma à outra sem perceber.
const DB_NAME = "rucad-propostas-db";
const DB_VERSION = 2; // Mantida: a versão anterior do app ainda precisa conseguir abrir o banco.
const PROPOSALS = "proposals";
const SETTINGS = "settings";
const PREFIX = "rucad-propostas-";
const JOURNAL = `${PREFIX}journal:`;

const strip = ({ _rev, _by, ...proposal }) => proposal;

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      for (const name of [PROPOSALS, SETTINGS]) {
        if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function indexedDbBackend(db) {
  // Só resolve quando a transação termina, que é quando o dado está de fato gravado.
  const run = (name, mode, work) =>
    new Promise((resolve, reject) => {
      const transaction = db.transaction(name, mode);
      let result;
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error("Gravação interrompida"));
      work(transaction.objectStore(name), (value) => {
        result = value;
      });
    });
  return {
    mode: "IndexedDB",
    all: () => run(PROPOSALS, "readonly", (store, done) => (store.getAll().onsuccess = (event) => done(event.target.result))),
    get: (id) => run(PROPOSALS, "readonly", (store, done) => (store.get(id).onsuccess = (event) => done(event.target.result))),
    update: (id, change) =>
      run(PROPOSALS, "readwrite", (store, done) => {
        store.get(id).onsuccess = (event) => {
          const next = change(event.target.result);
          if (next) store.put(next);
          done(next);
        };
      }),
    remove: (id) => run(PROPOSALS, "readwrite", (store) => store.delete(id)),
    getSetting: (id) => run(SETTINGS, "readonly", (store, done) => (store.get(id).onsuccess = (event) => done(event.target.result))),
    putSetting: (value) => run(SETTINGS, "readwrite", (store) => store.put(value))
  };
}

function localStorageBackend() {
  const read = (key, fallback) => JSON.parse(localStorage.getItem(PREFIX + key) || "null") ?? fallback;
  const write = (key, value) => localStorage.setItem(PREFIX + key, JSON.stringify(value));
  const settingKey = (id) => (id === "global-template" ? "template" : `setting-${id}`);
  return {
    mode: "localStorage",
    all: async () => read("proposals", []),
    get: async (id) => read("proposals", []).find((item) => item.id === id),
    update: async (id, change) => {
      const all = read("proposals", []);
      const next = change(all.find((item) => item.id === id));
      if (next) write("proposals", [next, ...all.filter((item) => item.id !== id)]);
      return next;
    },
    remove: async (id) => write("proposals", read("proposals", []).filter((item) => item.id !== id)),
    getSetting: async (id) => read(settingKey(id), undefined),
    putSetting: async (value) => write(settingKey(value.id), value)
  };
}

export async function openStorage() {
  let backend;
  try {
    backend = indexedDbBackend(await openDb());
  } catch {
    backend = localStorageBackend();
  }

  const tab = Math.random().toString(36).slice(2);
  const revisions = new Map();
  const channel = "BroadcastChannel" in globalThis ? new BroadcastChannel(DB_NAME) : null;
  const announce = (message) => channel?.postMessage(message);

  const save = async (proposal, writer = tab, base = revisions.get(proposal.id) || 0) => {
    let conflict = false;
    const saved = await backend.update(proposal.id, (stored) => {
      const current = stored?._rev || 0;
      conflict = Boolean(stored) && current !== base && stored._by !== writer;
      return conflict ? null : { ...proposal, _rev: Math.max(current, base) + 1, _by: writer };
    });
    if (conflict) return false;
    revisions.set(proposal.id, saved._rev);
    announce({ type: "saved", id: proposal.id });
    return true;
  };

  return {
    mode: backend.mode,
    /** Devolve false, sem gravar nada, se outra aba alterou a proposta nesse meio-tempo. */
    save: (proposal) => save(proposal),
    async loadAll() {
      const records = await backend.all();
      records.forEach((record) => record?.id && revisions.set(record.id, record._rev || 0));
      return records.map(strip);
    },
    async load(id) {
      const record = await backend.get(id);
      if (!record) return null;
      revisions.set(id, record._rev || 0);
      return strip(record);
    },
    async remove(id) {
      await backend.remove(id);
      revisions.delete(id);
      announce({ type: "removed", id });
    },
    getSetting: backend.getSetting,
    async putSetting(value) {
      await backend.putSetting(value);
      announce({ type: "setting", id: value.id });
    },
    onChange(listener) {
      if (channel) channel.onmessage = (event) => listener(event.data);
    },

    // Rascunho síncrono: sobrevive ao fechamento da aba antes da gravação terminar.
    draft(proposal) {
      try {
        localStorage.setItem(JOURNAL + proposal.id, JSON.stringify({ tab, base: revisions.get(proposal.id) || 0, proposal }));
      } catch {
        // Sem espaço para o rascunho: a gravação normal continua valendo.
      }
    },
    clearDraft(id) {
      try {
        localStorage.removeItem(JOURNAL + id);
      } catch {
        // Armazenamento bloqueado: não há rascunho para apagar.
      }
    },
    /** Grava os rascunhos que ficaram para trás. Devolve os que conflitam com outra aba. */
    async recoverDrafts() {
      const conflicts = [];
      let keys = [];
      try {
        keys = Object.keys(localStorage).filter((key) => key.startsWith(JOURNAL));
      } catch {
        return conflicts;
      }
      for (const key of keys) {
        let draft = null;
        try {
          draft = JSON.parse(localStorage.getItem(key));
        } catch {
          // Rascunho ilegível: descartado abaixo.
        }
        if (draft?.proposal?.id && !(await save(draft.proposal, draft.tab, draft.base))) conflicts.push(draft.proposal);
        localStorage.removeItem(key);
      }
      return conflicts;
    }
  };
}
