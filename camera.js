
import {
  FilesetResolver,
  PoseLandmarker
} from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/vision_bundle.mjs';

const video = document.getElementById('webcam');
const poseStatus = document.getElementById('poseStatus');
const startButton = document.getElementById('startCamera');
const stopButton = document.getElementById('stopCamera');

let detector = null;
let cameraStream = null;
let tracking = false;
let lastCheck = 0;

async function startCamera() {
  startButton.disabled = true;
  poseStatus.textContent = '正在載入人體辨識模型...';

  try {
    // 1. 載入 MediaPipe
    if (!detector) {
      const vision = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm'
      );

      detector = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
          delegate: 'CPU'
        },
        runningMode: 'VIDEO',
        numPoses: 1
      });
    }

    // 2. 開啟攝影機
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: false
    });

    video.srcObject = cameraStream;
    await video.play();

    tracking = true;
    poseStatus.textContent = '正在辨識，請試著舉手';
    detectPose();

  } catch (error) {
    console.error(error);
    poseStatus.textContent = '啟動失敗，請查看 Console';
    startButton.disabled = false;
    stopCamera();
  }
}

function detectPose() {
  if (!tracking) return;

  const now = performance.now();

  // 每100毫秒辨識一次，降低負擔
  if (video.readyState >= 2 && now - lastCheck >= 100) {
    lastCheck = now;

    const result = detector.detectForVideo(video, now);
    const points = result.landmarks[0];

    if (points) {
      // 人體姿態關鍵點編號
      const leftShoulder = points[11];
      const rightShoulder = points[12];
      const leftWrist = points[15];
      const rightWrist = points[16];

      // 畫面中 y 越小，代表位置越高
      const leftRaised =leftWrist.y < leftShoulder.y - 0.05;

      const rightRaised =rightWrist.y < rightShoulder.y - 0.05;

// Day 04：偵測頭部傾斜

// MediaPipe 的左右耳關鍵點
const leftEar = points[7];
const rightEar = points[8];

let headTilt = 0;

if (leftEar && rightEar) {

  // 計算兩耳的水平與垂直距離
  const dx = Math.abs(rightEar.x - leftEar.x);
  const dy = rightEar.y - leftEar.y;

  // 避免距離過小造成不穩定
  if (dx > 0.035) {
    headTilt = Math.atan2(dy, dx);
  }

  // 將角度限制在 -0.3 到 +0.3
  headTilt = Math.max(-0.3, Math.min(0.3, headTilt));
}


      window.dispatchEvent(new CustomEvent('viewerPose', {
        detail: {
          leftRaised: leftRaised,
          rightRaised: rightRaised,
          headTilt: headTilt
        }
      }));

      if (leftRaised || rightRaised) {
        poseStatus.textContent = '偵測到舉手！';
      } else {
        poseStatus.textContent = '已偵測到人體，請試著舉手';
      }

    } else {
      poseStatus.textContent = '尚未偵測到人體';
      window.dispatchEvent(new CustomEvent('viewerPose', {
      detail: {
        leftRaised: false,
        rightRaised: false,
        headTilt: 0
      }
    }));
    }
  }

  requestAnimationFrame(detectPose);
}

function stopCamera() {
  tracking = false;

  if (cameraStream) {
    cameraStream.getTracks().forEach(track => track.stop());
    cameraStream = null;
  }

  video.srcObject = null;
  startButton.disabled = false;
  poseStatus.textContent = '攝影機已關閉';
}

startButton.addEventListener('click', startCamera);
stopButton.addEventListener('click', stopCamera);
