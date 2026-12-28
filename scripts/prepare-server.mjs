import { readFileSync } from "node:fs";
import { randomBytes, generateKeyPairSync } from "node:crypto";
const [host, mail] = process.argv.slice(2);
if (
  !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host || "") ||
  !/^[-a-z0-9._+]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(mail || "")
)
  throw Error("Укажите домен без https:// и контактный email для VAPID");
const key = () => randomBytes(32).toString("hex");
const password = key();
const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const { x, y, d } = privateKey.export({ format: "jwk" });
const pub = Buffer.concat([
  Buffer.from([4]),
  Buffer.from(x, "base64url"),
  Buffer.from(y, "base64url"),
]).toString("base64url");
const config = {
  DOMAIN: host.toLowerCase(),
  APP_URL: "https://" + host.toLowerCase(),
  POSTGRES_PASSWORD: password,
  DATABASE_URL: "postgresql://dayline:" + password + "@db:5432/dayline",
  AUTH_SECRET: key(),
  TOKEN_KEY: key(),
  SETUP_CODE: key(),
  VAPID_SUBJECT: "mailto:" + mail,
  VAPID_PRIVATE_KEY: d,
  VAPID_PUBLIC_KEY: pub,
};
const template = readFileSync(".env.example", "utf8");
process.stdout.write(
  template.replace(/^([A-Z_]+)=.*$/gm, (match, k) =>
    Object.hasOwn(config, k) ? k + "=" + config[k] : match,
  ),
);
