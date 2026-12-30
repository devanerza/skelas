// Entry point: requires compiled output (npm run build).
try {
  require("./dist/server.js");
} catch (err) {
  if (err && err.code === "MODULE_NOT_FOUND" && String(err.message).includes("dist/server")) {
    console.error("Build output missing. Run `npm run build` first.");
    process.exit(1);
  }
  throw err;
}
