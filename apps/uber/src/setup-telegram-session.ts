import { TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions';
import input from 'input';
import fs from 'fs';
import path from 'path';
import { config } from './config/env';
import { SessionStorage } from './storage/sessionStorage';

function sanitizePhoneNumber(rawPhone: string): string {
  let digits = rawPhone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10 || digits.length === 11) {
    digits = `55${digits}`;
  }
  return `+${digits}`;
}

async function main() {
  console.log('====================================================');
  console.log('   LOGIN E CONFIGURAÇÃO DE SESSÃO TELEGRAM (GramJS) ');
  console.log('====================================================');

  const apiId = config.tgApiId || Number(await input.text('Digite seu Telegram API ID: '));
  const apiHash = config.tgApiHash || (await input.text('Digite seu Telegram API Hash: '));

  if (!apiId || !apiHash) {
    console.error('API ID e API Hash são obrigatórios!');
    process.exit(1);
  }

  const rawPhone = await input.text('Digite o número de telefone da nova conta com DDD (ex: 83999999999): ');
  const phone = sanitizePhoneNumber(rawPhone);
  console.log(`\nIniciando conexão para o número: ${phone}...`);

  const client = new TelegramClient(new StringSession(''), Number(apiId), apiHash, {
    connectionRetries: 5,
    useWSS: false,
  });

  await client.start({
    phoneNumber: async () => phone,
    password: async () => await input.text('Digite a senha de 2FA do Telegram (se houver, ou aperte Enter): '),
    phoneCode: async () => await input.text('Digite o código de 5 dígitos recebido no seu Telegram: '),
    onError: (err: Error) => console.error('Erro de autenticação:', err.message),
  });

  const sessionString = (client.session as StringSession).save();
  console.log('\n✅ Autenticação realizada com sucesso no Telegram MTProto!');

  // 1. Salva no storage/session.txt
  const sessionFile = config.tgSessionFile || 'storage/session.txt';
  const sessionStorage = new SessionStorage(sessionFile);
  sessionStorage.saveSession(sessionString);
  console.log(`✅ Nova sessão salva em disco: ${sessionFile}`);

  // 2. Atualiza o .env
  try {
    const envPath = path.resolve(process.cwd(), '.env');
    if (fs.existsSync(envPath)) {
      let envContent = fs.readFileSync(envPath, 'utf8');
      if (envContent.includes('TG_PHONE_NUMBER=')) {
        envContent = envContent.replace(/TG_PHONE_NUMBER=.*/g, `TG_PHONE_NUMBER=${phone}`);
      } else {
        envContent += `\nTG_PHONE_NUMBER=${phone}`;
      }
      fs.writeFileSync(envPath, envContent, 'utf8');
      console.log(`✅ Arquivo .env atualizado com TG_PHONE_NUMBER=${phone}`);
    }
  } catch (err: any) {
    console.warn('Aviso ao atualizar .env:', err.message);
  }

  console.log('\n====================================================');
  console.log('   SESSÃO CONFIGURADA E PRONTA PARA OPERAÇÃO! 🚀   ');
  console.log('====================================================');
  await client.disconnect();
  process.exit(0);
}

main().catch((err) => {
  console.error('Falha fatal na configuração:', err);
  process.exit(1);
});
