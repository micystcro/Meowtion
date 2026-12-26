import {
  FilesetResolver,
  PoseLandmarker
} from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/vision_bundle.mjs';

// 01｜攝影機與 MediaPipe 變數
const video = document.getElementById('webcam');
const poseStatus = document.getElementById('poseStatus');
const startButton = document.getElementById('startCamera');
const stopButton = document.getElementById('stopCamera');
const cameraModeInput = document.getElementById('cameraMode');
let detector = null;
let cameraStream = null;
let tracking = false;
let lastCheck = 0;
let frameId = null;
let session = 0;
let startStage = '尚未開始';

function sendNeutralPose() {
  window.dispatchEvent(new CustomEvent('viewerPose', {
    detail: { leftRaised: false, rightRaised: false, headTilt: 0 }
  }));
}

// 02｜啟動攝影機（僅允許一條辨識迴圈）
async function startCamera() {
  if (tracking || startButton.disabled) return;
  if (cameraStream) {
    cameraStream.getTracks().forEach(track => track.stop());
    cameraStream = null;
    video.srcObject = null;
  }
  const mySession = ++session;
  startButton.disabled = true;
  startStage = '檢查安全環境';
  poseStatus.textContent = '正在確認攝影機環境…';

  try {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('此頁面無法使用攝影機 API。請用 VS Code Live Server，以 http://localhost 或 http://127.0.0.1 開啟，避免直接開啟 file:// 檔案。');
    }

    // 先開啟攝影機，避免載入 MediaPipe 失敗時連預覽畫面都無法顯示。
    startStage = '取得攝影機權限';
    poseStatus.textContent = '請允許瀏覽器使用攝影機…';
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    if (mySession !== session) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    cameraStream = stream;
    video.srcObject = stream;
    startStage = '啟動攝影機預覽';
    await video.play();
    if (mySession !== session) return;

    // 視訊可先預覽，姿態模型初始化成功後才啟用骨架控制。
    poseStatus.textContent = '攝影機畫面已開啟，正在載入姿態辨識模型…';

    if (!detector) {
      startStage = '下載 MediaPipe WASM';
      poseStatus.textContent = '攝影機已開啟，正在下載姿態辨識程式…';
      const vision = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm'
      );
      if (mySession !== session) return;
      startStage = '建立姿態模型';
      poseStatus.textContent = '攝影機已開啟，正在初始化姿態辨識模型…';
      detector = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
          delegate: 'CPU'
        },
        runningMode: 'VIDEO',
        numPoses: 1
      });
    }
    if (mySession !== session) return;
    startStage = '姿態辨識啟動成功';
    cameraModeInput.checked = true;
    cameraModeInput.dispatchEvent(new Event('change'));
    tracking = true;
    lastCheck = 0;
    poseStatus.textContent = '姿態辨識已啟動，請試著舉手';
    detectPose();
  } catch (error) {
    if (mySession !== session) return;
    console.error('攝影機/姿態模型啟動失敗，階段：' + startStage, error, error?.stack);
    const message = error?.name === 'NotAllowedError'
      ? '攝影機權限被拒絕：請點網址列左側的網站權限圖示，允許攝影機後重試。'
      : error?.name === 'NotFoundError'
        ? '找不到可用的攝影機：請檢查裝置是否連接。'
        : error?.name === 'NotReadableError'
          ? '攝影機被其他應用程式占用，請先關閉其他程式後重試。'
          : '攝影機/姿態模型啟動失敗：' + (error?.message || String(error));
    const previewActive = Boolean(cameraStream?.getVideoTracks().some(track => track.readyState === 'live'));
    // MediaPipe 無法載入時保留攝影機預覽，以便區分權限問題與模型問題。
    if (!previewActive) {
      stopCamera();
    } else {
      cameraModeInput.checked = false;
      cameraModeInput.dispatchEvent(new Event('change'));
    }
    poseStatus.textContent = `失敗階段：${startStage}。${message}` + (previewActive ? '（攝影機畫面仍可使用；姿態辨識尚未啟動。）' : '');
  } finally {
    if (mySession === session && !tracking) startButton.disabled = false;
  }
}

// 03｜每 100 毫秒辨識一次，其他影格仍維持畫面更新
function detectPose() {
  if (!tracking) return;
  const now = performance.now();
  if (video.readyState >= 2 && now - lastCheck >= 100) {
    lastCheck = now;
    try {
      const result = detector.detectForVideo(video, now);
      const points = result.landmarks?.[0];
      if (points) {
        const leftShoulder = points[11];
        const rightShoulder = points[12];
        const leftWrist = points[15];
        const rightWrist = points[16];
        const leftRaised = leftWrist.y < leftShoulder.y - 0.05;
        const rightRaised = rightWrist.y < rightShoulder.y - 0.05;

        const leftEar = points[7];
        const rightEar = points[8];
        let headTilt = 0;
        if (leftEar && rightEar) {
          const dx = Math.abs(rightEar.x - leftEar.x);
          const dy = rightEar.y - leftEar.y;
          if (dx > 0.035) headTilt = Math.atan2(dy, dx);
          headTilt = Math.max(-0.3, Math.min(0.3, headTilt));
        }

        // 舉手偵測時忽略臉部遮擋造成的頭部角度誤判。
        const safeHeadTilt = (leftRaised || rightRaised) ? 0 : headTilt;
        window.dispatchEvent(new CustomEvent('viewerPose', {
          detail: { leftRaised, rightRaised, headTilt: safeHeadTilt }
        }));
        poseStatus.textContent = leftRaised || rightRaised
          ? '偵測到舉手！'
          : '已偵測到人體，請試著舉手';
      } else {
        sendNeutralPose();
        poseStatus.textContent = '尚未偵測到人體';
      }
    } catch (error) {
      console.error('姿態辨識錯誤：', error);
      sendNeutralPose();
      poseStatus.textContent = '辨識發生錯誤，請查看 Console';
      stopCamera();
      return;
    }
  }
  frameId = requestAnimationFrame(detectPose);
}

// 04｜停止辨識，並清除上一次的姿態
function stopCamera() {
  session += 1;
  tracking = false;
  if (frameId !== null) {
    cancelAnimationFrame(frameId);
    frameId = null;
  }
  if (cameraStream) {
    cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
  }
  video.srcObject = null;
  startButton.disabled = false;
  cameraModeInput.checked = false;
  cameraModeInput.dispatchEvent(new Event('change'));
  sendNeutralPose();
  poseStatus.textContent = '攝影機已關閉';
}

startButton.addEventListener('click', startCamera);
stopButton.addEventListener('click', stopCamera);
window.addEventListener('pagehide', stopCamera);
