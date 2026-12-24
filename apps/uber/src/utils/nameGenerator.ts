/**
 * Utilitário para geração de nomes e identidades brasileiras realistas
 * com suporte a Masculino, Feminino, Aleatório e Customizado,
 * além de e-mails únicos no domínio @outlook.com.
 */

const NOMES_MASCULINOS = [
  'Pedro', 'Lucas', 'Gabriel', 'Matheus', 'Guilherme', 'Felipe', 'Rodrigo', 'Gustavo',
  'Leonardo', 'Rafael', 'Arthur', 'Bernardo', 'Heitor', 'Davi', 'Lorenzo', 'Theo',
  'Samuel', 'Enzo', 'Thiago', 'Bruno', 'Caio', 'Eduardo', 'Diego', 'Vinicius',
  'Henrique', 'Murilo', 'Otavio', 'Joao', 'Marcos', 'Andre', 'Daniel', 'Carlos',
  'Fernando', 'Alexandre', 'Renan', 'Vitor', 'Igor', 'Marcelo', 'Ricardo', 'Fabio'
];

const NOMES_FEMININOS = [
  'Mariana', 'Julia', 'Beatriz', 'Larissa', 'Camila', 'Fernanda', 'Gabriela', 'Amanda',
  'Leticia', 'Bruna', 'Carolina', 'Isabella', 'Helena', 'Alice', 'Sophia', 'Manuela',
  'Valentina', 'Laura', 'Luiza', 'Giovanna', 'Yasmin', 'Rafaela', 'Melissa', 'Rebeca',
  'Lorena', 'Bianca', 'Clara', 'Natalia', 'Vitoria', 'Jessica', 'Vanessa', 'Renata',
  'Priscila', 'Patricia', 'Juliana', 'Daniela', 'Aline', 'Sabrina', 'Tamires', 'Carla'
];

const SOBRENOMES = [
  'Silva', 'Santos', 'Oliveira', 'Souza', 'Rodrigues', 'Ferreira', 'Alves', 'Pereira',
  'Lima', 'Gomes', 'Costa', 'Ribeiro', 'Martins', 'Carvalho', 'Almeida', 'Lopes',
  'Soares', 'Fernandes', 'Vieira', 'Barbosa', 'Rocha', 'Dias', 'Nascimento', 'Andrade',
  'Moreira', 'Nunes', 'Marques', 'Machado', 'Mendes', 'Freitas', 'Cardoso', 'Ramos',
  'Goncalves', 'Santana', 'Teixeira', 'Moura', 'Cavalcanti', 'Castro', 'Melo', 'Campos'
];

export type GenderOption = 'aleatorio' | 'masculino' | 'feminino' | 'customizado';

export interface GeneratedIdentity {
  firstName: string;
  lastName: string;
  email: string;
  emailPassword: string;
}

function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function getRandomItem<T>(array: T[]): T {
  return array[Math.floor(Math.random() * array.length)];
}

function getRandomSuffix(length = 4): string {
  return Math.random().toString(36).substring(2, 2 + length);
}

/**
 * Gera uma identidade completa (Nome, Sobrenome, E-mail @outlook.com e Senha)
 * com base na preferência de gênero ou customização do usuário.
 */
export function generatePersonIdentity(
  gender: GenderOption = 'aleatorio',
  customFirst?: string,
  customLast?: string
): GeneratedIdentity {
  let firstName = '';
  let lastName = '';

  const cleanCustomFirst = (customFirst || '').trim();
  const cleanCustomLast = (customLast || '').trim();

  if (gender === 'customizado' && cleanCustomFirst) {
    firstName = cleanCustomFirst;
    lastName = cleanCustomLast || getRandomItem(SOBRENOMES);
  } else if (gender === 'masculino') {
    firstName = getRandomItem(NOMES_MASCULINOS);
    lastName = getRandomItem(SOBRENOMES);
  } else if (gender === 'feminino') {
    firstName = getRandomItem(NOMES_FEMININOS);
    lastName = getRandomItem(SOBRENOMES);
  } else {
    // Aleatório (50% masculino / 50% feminino)
    const isMale = Math.random() >= 0.5;
    firstName = isMale ? getRandomItem(NOMES_MASCULINOS) : getRandomItem(NOMES_FEMININOS);
    lastName = getRandomItem(SOBRENOMES);
  }

  // Gera e-mail único realista com @outlook.com
  const firstSlug = slugify(firstName);
  const lastSlug = slugify(lastName);
  const randomSuffix = getRandomSuffix(4);
  const randomDigits = Math.floor(10 + Math.random() * 90);

  // Variações de formato 100% compatíveis com validação Uber
  const emailFormats = [
    `${firstSlug}.${lastSlug}${randomDigits}@outlook.com`,
    `${firstSlug}${lastSlug}${randomDigits}@outlook.com`,
    `${firstSlug}.${lastSlug}${randomDigits}${randomSuffix}@outlook.com`,
    `${firstSlug}${lastSlug}${randomSuffix}@outlook.com`,
  ];
  const email = emailFormats[Math.floor(Math.random() * emailFormats.length)];

  // Senha forte para a conta
  const emailPassword = `Uber2026!${randomSuffix}`;

  return {
    firstName,
    lastName,
    email,
    emailPassword,
  };
}
