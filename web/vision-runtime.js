export async function loadLocalDetector() {
  const assets = new URL('./assets/vision/', import.meta.url);
  const {FaceLandmarker, FilesetResolver} = await import(new URL('vision_bundle.mjs', assets).href);
  const fileset = await FilesetResolver.forVisionTasks(new URL('wasm', assets).href);
  return FaceLandmarker.createFromOptions(fileset, {
    baseOptions: {modelAssetPath:new URL('face_landmarker.task', assets).href, delegate:'CPU'},
    runningMode:'VIDEO', numFaces:2, outputFaceBlendshapes:false,
    outputFacialTransformationMatrixes:true, minFaceDetectionConfidence:0.65,
    minFacePresenceConfidence:0.65, minTrackingConfidence:0.65
  });
}
