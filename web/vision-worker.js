// A classic worker supports the WASM runtime's importScripts loader.
let detector;
self.onmessage = async ({data}) => {
  try {
    if (data.type === 'init') {
      const runtime = await import('./vision-runtime.js');
      detector = await runtime.createCameraTracker(data.phoneDetection);
      self.postMessage({ready:true,phoneReady:detector.phoneReady});
    } else if (data.type === 'frame') {
      self.postMessage(detector.detect(data.frame, data.at,data.phoneDetection));
    }
  } catch {
    self.postMessage({error:'Local face tracking could not process a camera frame.'});
  } finally {
    data.frame?.close();
  }
};
