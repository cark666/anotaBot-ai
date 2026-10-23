import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const envFile = resolve(process.cwd(), ".env");

if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const [command, ...args] = process.argv.slice(2);

if (!command) {
  console.error("Uso: node scripts/run-with-env.mjs <comando> [...args]");
  process.exit(1);
}

const isWindows = process.platform === "win32";
const executable = isWindows ? (process.env.ComSpec ?? "cmd.exe") : command;
const commandArgs = isWindows ? ["/d", "/s", "/c", command, ...args] : args;

const child = spawn(executable, commandArgs, {
  env: process.env,
  stdio: "inherit",
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
