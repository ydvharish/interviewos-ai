import {orientation} from './pose.js';

const PHONE_CONFIDENCE = 0.45;
const assets = new URL('./assets/vision/',import.meta.url);
async function runtime() {
  const sdk = await import(new URL('vision_bundle.mjs',assets).href);
  const fileset = await sdk.FilesetResolver.forVisionTasks(new URL('wasm',assets).href);
  return {sdk,fileset};
}

export async function loadLocalDetector() {
  const {sdk:{FaceLandmarker},fileset} = await runtime();
  return FaceLandmarker.createFromOptions(fileset, {
    baseOptions: {modelAssetPath:new URL('face_landmarker.task', assets).href, delegate:'CPU'},
    runningMode:'VIDEO', numFaces:2, outputFaceBlendshapes:false,
    outputFacialTransformationMatrixes:true, minFaceDetectionConfidence:0.65,
    minFacePresenceConfidence:0.65, minTrackingConfidence:0.65
  });
}

export async function loadPhoneDetector() {
  const {sdk:{ObjectDetector},fileset}=await runtime();
  return ObjectDetector.createFromOptions(fileset,{
    baseOptions:{modelAssetPath:new URL('efficientdet_lite0_int8.tflite',assets).href,delegate:'CPU'},
    runningMode:'VIDEO',maxResults:3,scoreThreshold:PHONE_CONFIDENCE,categoryAllowlist:['cell phone']
  });
}

export function phoneVisible(result) {
  return result?.detections?.some(detection => detection.categories?.some(category =>
    category.categoryName === 'cell phone' && category.score >= PHONE_CONFIDENCE)) || false;
}

export async function createCameraTracker(wantPhone) {
  const face=await loadLocalDetector();
  let phone=null,lastPhone=-Infinity;
  if (wantPhone) {
    try {phone=await loadPhoneDetector();} catch { /* Face tracking works independently. */ }
  }
  return {
    phoneReady:!!phone,
    detect(frame,at,checkPhone=true) {
      const faceResult=face.detectForVideo(frame,at);
      const result={count:faceResult.faceLandmarks.length,
        pose:orientation(faceResult.facialTransformationMatrixes[0]?.data)};
      // Space out object inference while leaving time for confirmation within two seconds.
      if (checkPhone && phone && at-lastPhone>=300) {
        lastPhone=at;
        try {result.phone=phoneVisible(phone.detectForVideo(frame,at));}
        catch {phone.close();phone=null;result.phoneUnavailable=true;this.phoneReady=false;}
      }
      return result;
    },
    close() {face.close();phone?.close();}
  };
}
