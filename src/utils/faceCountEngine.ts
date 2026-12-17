/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { FilesetResolver, FaceDetector } from '@mediapipe/tasks-vision';

let detectorInstance: FaceDetector | null = null;
let detectorPromise: Promise<FaceDetector | null> | null = null;

async function getFaceDetector(): Promise<FaceDetector | null> {
  if (detectorInstance) return detectorInstance;
  if (detectorPromise) return detectorPromise;

  detectorPromise = (async () => {
    try {
      const vision = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm'
      );
      const modelAssetPath =
        'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';

      try {
        detectorInstance = await FaceDetector.createFromOptions(vision, {
          baseOptions: { modelAssetPath, delegate: 'GPU' },
          runningMode: 'IMAGE',
          minDetectionConfidence: 0.45
        });
      } catch {
        detectorInstance = await FaceDetector.createFromOptions(vision, {
          baseOptions: { modelAssetPath, delegate: 'CPU' },
          runningMode: 'IMAGE',
          minDetectionConfidence: 0.45
        });
      }
      return detectorInstance;
    } catch (err) {
      console.warn('[FaceCount] Could not initialize FaceDetector:', err);
      detectorPromise = null;
      return null;
    }
  })();

  return detectorPromise;
}

/**
 * Counts how many people/faces appear in a static photo.
 * Returns `null` if detection could not run (e.g. offline without cached model).
 */
export async function countFacesInImage(img: HTMLImageElement): Promise<number | null> {
  if (!img || !img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) {
    return null;
  }
  const detector = await getFaceDetector();
  if (!detector) return null;

  try {
    const result = detector.detect(img);
    return result?.detections?.length ?? 0;
  } catch (err) {
    console.warn('[FaceCount] Detection failed:', err);
    return null;
  }
}
