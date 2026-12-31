// Textos padrão da RUCAD, usados quando o navegador ainda não tem um padrão salvo.
export const defaultTemplate = () => ({
  id: "global-template",
  presentation:
    "Oferecemos soluções completas em assessoria, consultorias e laudos elétricos, com expertise em comissionamento de sistemas elétricos de potência, manutenção preventiva e corretiva de subestações e usinas fotovoltaicas. Atuamos na elaboração de projetos elétricos, SPDA, construção de subestações e redes de média e baixa tensão, tanto em áreas urbanas quanto rurais.\n\nNossa atuação também inclui a manutenção de grupos geradores, além de soluções em eficiência energética para otimizar o consumo e reduzir custos. Com foco na confiabilidade e segurança, realizamos comissionamento de transformadores, cabines primárias e sistemas de aterramento.\n\nNosso compromisso é entregar soluções técnicas de alta qualidade, com foco em inovação e sustentabilidade, para garantir a máxima performance e segurança nos sistemas elétricos.",
  bank:
    "Razão Social: RUCAD ENGENHARIA LTDA\nNome Fantasia: RUCAD ENGENHARIA\nCNPJ: 44.499.587/0001-09\nData de Constituição: 06/12/2021\nInscrição Estadual: 28.483.794-6 (leia a observação)\nInscrição Municipal: 0032131600-0\nEndereço: Av. Gunter Hans, 3281\nBairro: Conjunto Aero Rancho\nCEP: 79.085-108\nCidade/UF: Campo Grande/MS\nTelefone: (67) 99650-6767\nE-mail: financeiro@rucadengenharia.com.br\n\nBanco: 077 (Banco Inter)\nAgência: 0001\nConta Corrente: 17533554-0\nChave Pix: 44.499.587/0001-09\n\nBanco: 001 (Banco do Brasil)\nAgência: 2936-0\nConta Corrente: 50011-9\nChave Pix: financeiro@rucadengenharia.com.br",
  validity: "Esta proposta tem validade de 7 (sete) dias.",
  engineers:
    "Jônatas de Almeida Carvalho\nEngenheiro Eletricista\nResponsável Técnico\nCREA-SP 5063066987\nCPF 405.229.188-32\nTelefone (67) 99254-4268\n\nWellington Ruffo de Souza\nEngenheiro Eletricista\nResponsável Técnico\nCREA-MS 18135-D\nCPF 031.650.681-86\nTelefone (67) 99629-1947"
});

// Cláusulas com que toda proposta nova começa. Trechos entre [colchetes] precisam
// ser preenchidos e são cobrados antes da exportação.
export const defaultBlocks = () => ({
  opening:
    "Conforme solicitado, enviamos proposta de [SERVIÇO], a ser realizada no [EMPREENDIMENTO] na cidade de [CIDADE/UF], tendo como premissas as seguintes informações:",
  scope: "",
  compliance:
    "A contratada deverá cumprir integralmente as exigências técnicas, normativas e documentais da concessionária Energisa, incluindo utilização de materiais homologados, observância das normas NBR e NR aplicáveis, e apresentação de toda a documentação técnica exigida para aceite da obra, sob pena de retenção de pagamentos até a regularização.",
  notes:
    "1. Os valores dos materiais são estimados, assim, poderão sofrer alteração em virtude do refinamento do escopo do projeto.\n2. A proposta em questão contempla o faturamento direto à RUCAD ENGENHARIA na aquisição dos materiais necessários para a realização dos serviços (empreitada global), EXCETO: postes e transformadores.\n3. Na execução dos serviços por terceiros, os materiais e equipamentos utilizados na execução direta da obra pelo interessado devem ser novos e de fornecedores homologados pela Energisa MS, acompanhados das respectivas notas fiscais e termos de garantia dos fabricantes, sendo vedada a utilização de materiais ou equipamentos reformados ou reaproveitados, por tratar-se de ativos a serem incorporados.\n4. A RUCAD ENGENHARIA será responsável por todo o transporte interno no canteiro de obras, dos materiais e equipamentos, tanto o seu transporte vertical como horizontal.\n5. Os valores referentes ao FRETE, previstos no escopo de materiais, poderão ser dispensados caso a contratada utilize fornecedores homologados sediados na mesma cidade da obra ou que ofereçam entrega gratuita.\n6. O prazo estimado para fabricação, transporte e entrega de materiais críticos como postes e transformadores é de aproximadamente 60 dias, considerando os fornecedores base desta proposta. Caso haja necessidade de acelerar o cronograma, o contratante poderá optar por fornecedores de outras praças que ofereçam prazos reduzidos, ainda que isso possa impactar o custo final.",
  guarantees:
    "O prazo de garantia dos serviços será de 90 (noventa) dias, contados a partir da data de doação da rede à concessionária de energia.\n\nDurante o período de garantia, a Contratada obriga-se a reparar, corrigir, remover, reconstruir ou substituir, às suas expensas, no prazo estabelecido pela fiscalização, quaisquer defeitos, falhas ou incorreções resultantes da execução dos serviços, ainda que ocultos, nos termos do art. 618 do Código Civil Brasileiro.\n\nNos casos de vícios ocultos, o prazo de garantia será contado a partir da constatação do defeito, observando-se o disposto no referido artigo.",
  payment: "30 DDL"
});

export const defaultScheduleNotes =
  "1 - Considerando a disponibilidade de todos os materiais.\n2 - Para solicitar a ligação da unidade, a extensão de rede (se houver) deve estar concluída, bem como a execução do Ponto de Entrega, cuja responsabilidade pela execução é da Energisa MS e a mesma dispõe de 120 dias para execução.";
