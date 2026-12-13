// A classic worker supports the WASM runtime's importScripts loader.
let detector;
let orientation;
self.onmessage = async ({data}) => {
  try {
    if (data.type === 'init') {
      const runtime = await import('./vision-runtime.js');
      ({orientation} = await import('./pose.js'));
      detector = await runtime.loadLocalDetector();
      self.postMessage({ready:true});
    } else if (data.type === 'frame') {
      const result = detector.detectForVideo(data.frame, data.at);
      self.postMessage({count:result.faceLandmarks.length,
        pose:orientation(result.facialTransformationMatrixes[0]?.data)});
    }
  } catch {
    self.postMessage({error:'Local face tracking could not process a camera frame.'});
  } finally {
    data.frame?.close();
  }
};
