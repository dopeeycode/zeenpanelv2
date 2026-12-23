// Pede usuário e senha no terminal e grava o admin em apps/api/.env. A senha em si não é salva.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { hashPassword } from "../password.js";
import { usernameSchema } from "../username.js";

const envPath = fileURLToPath(new URL("../../.env", import.meta.url));
const examplePath = fileURLToPath(new URL("../../.env.example", import.meta.url));

let hidden = false;
const output = new Writable({
  write(chunk, _encoding, done) {
    if (!hidden) process.stdout.write(chunk);
    done();
  },
});
const prompt = createInterface({ input: process.stdin, output, terminal: true });
const askHidden = async (question: string) => {
  process.stdout.write(question);
  hidden = true;
  const answer = await prompt.question("");
  hidden = false;
  process.stdout.write("\n");
  return answer;
};

const username = usernameSchema.safeParse(await prompt.question("Usuário do admin: "));
const password = await askHidden("Senha (não aparece enquanto você digita): ");
const repeated = await askHidden("Repita a senha: ");
prompt.close();

const problem = !username.success
  ? username.error.issues[0]?.message
  : password.length < 12
    ? "Use pelo menos 12 caracteres na senha."
    : password !== repeated
      ? "As senhas não são iguais."
      : null;

if (problem || !username.success) {
  console.error(`${problem} Nada foi alterado.`);
  process.exitCode = 1;
} else {
  let content = readFileSync(existsSync(envPath) ? envPath : examplePath, "utf8");
  const values = { ADMIN_USERNAME: username.data, ADMIN_PASSWORD_HASH: await hashPassword(password) };
  for (const [key, value] of Object.entries(values)) {
    const line = new RegExp(`^${key}=.*$`, "m");
    content = line.test(content) ? content.replace(line, () => `${key}=${value}`) : `${content.trimEnd()}\n${key}=${value}\n`;
  }
  writeFileSync(envPath, content, { mode: 0o600 });
  console.log("Admin salvo em apps/api/.env. Reinicie a API para usar o novo login.");
}
