// Extract the worker embedded by the pinned SDK so the host can give it its own CSP.
const fs = require("node:fs/promises");
const path = require("node:path");
const vm = require("node:vm");

async function packageWorker(directory) {
  const sdkPath = path.join(directory, "vosk.js");
  const sdk = await fs.readFile(sdkPath, "utf8");
  let captured;
  class CaptureURL extends URL {
    static createObjectURL(blob) { captured = blob; return "blob:https://builder.invalid/worker"; }
    static revokeObjectURL() {}
  }
  class CaptureWorker {
    postMessage() {}
    addEventListener() {}
  }
  const location = new URL("https://builder.invalid/");
  const scope = {Blob, URL: CaptureURL, Worker: CaptureWorker, location, console, atob, btoa,
    crypto: require('node:crypto').webcrypto, navigator: {userAgent: 'packaging'},
    Uint8Array, TextDecoder, TextEncoder, EventTarget, CustomEvent,
    document: {baseURI: location.href, currentScript: {src: location.href + "vosk.js"}}};
  scope.self = scope.window = scope;
  vm.runInNewContext(sdk, scope, {filename: "vosk.js"});
  new scope.Vosk.Model(location.href + "english.tar.gz");
  if (!(captured instanceof Blob) || captured.size < 100000) throw Error("Bundled worker extraction failed");
  await fs.writeFile(path.join(directory, "vosk-worker.js"), await captured.text());
  // The vendor creates a Worker inside its own lexical scope. Resolve the sibling
  // script relative to its SDK, including when installed under a Pages project path.
  const wrapper = "(function (Worker) {\n" + sdk +
    "\n}).call(globalThis, (url => class extends globalThis.Worker {" +
    "constructor(_embedded, options) {super(url, options);}" +
    "})(new URL('vosk-worker.js', document.currentScript.src).href));\n";
  await fs.writeFile(sdkPath, wrapper);
}
packageWorker(process.argv[2]).catch(error => {console.error('Could not package speech worker:', error.message); process.exitCode = 1;});
