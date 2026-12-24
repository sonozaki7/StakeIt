import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import type { Pose } from './counter';

export type Facing = 'user' | 'environment';

export async function openCamera(facing: Facing): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('The camera only works on a secure page (https), or on localhost.');
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
    });
  } catch (cause) {
    const name = (cause as DOMException).name;
    if (name === 'NotAllowedError') throw new Error('The camera is blocked. Allow it for this site in your browser, then try again.');
    if (name === 'NotFoundError') throw new Error('No camera was found on this device.');
    if (name === 'NotReadableError') throw new Error('Another app is using the camera. Close it and try again.');
    throw new Error('The camera could not be started. Please try again.');
  }
}

/** Some computers only pretend to have a graphics card. Their processor is faster at finding joints. */
function hasGraphicsCard(): boolean {
  const context = document.createElement('canvas').getContext('webgl2');
  const names = context?.getExtension('WEBGL_debug_renderer_info');
  const name = context && String(context.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : context.RENDERER));
  context?.getExtension('WEBGL_lose_context')?.loseContext();
  return !!name && !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
}

/**
 * Finds body joints in a picture, on this device. The library and the model come
 * from our own site. Newer versions of the library (1.0 and up) report usage to
 * Google, so it stays at 0.10.35. The page also blocks requests to other sites.
 */
export async function loadPoseFinder(): Promise<{ find: (video: HTMLVideoElement, time: number) => Pose | null; close: () => void }> {
  const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
  const files = await FilesetResolver.forVisionTasks('/pose');
  const create = (delegate: 'GPU' | 'CPU'): Promise<PoseLandmarker> =>
    PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: '/pose/pose_landmarker_lite.task', delegate },
      runningMode: 'VIDEO',
      numPoses: 1,
    });
  const finder = await (hasGraphicsCard() ? create('GPU').catch(() => create('CPU')) : create('CPU'));

  return {
    find: (video, time) => {
      const joints = finder.detectForVideo(video, time).landmarks[0];
      if (!joints) return null;
      const aspect = video.videoWidth / video.videoHeight;
      return joints.map(({ x, y, visibility }) => ({ x: x * aspect, y, visibility: visibility ?? 0 }));
    },
    close: () => finder.close(),
  };
}

/** Calls back for every new camera picture. Returns a function that stops it. */
export function onEachPicture(video: HTMLVideoElement, callback: (time: number) => void): () => void {
  let stopped = false;
  let last = 0;
  const step = (): void => {
    if (stopped) return;
    // Times have to go up, or the model refuses the picture.
    const now = Math.max(last + 1, Math.round(performance.now()));
    if (video.readyState >= 2 && video.videoWidth > 0) {
      last = now;
      callback(now);
    }
    wait();
  };
  const wait = (): void => {
    if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(step);
    else requestAnimationFrame(step);
  };
  wait();
  return () => {
    stopped = true;
  };
}
