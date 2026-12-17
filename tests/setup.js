const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");

module.exports = async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "subora-e2e-"));
  process.env.SUBORA_BINARY = path.join(dir, "subora");
  execFileSync("go", ["build", "-buildvcs=false", "-o", process.env.SUBORA_BINARY, "./cmd/subora"]);
  return async () => fs.rmSync(dir, { recursive: true, force: true });
};
