import React from "react";
import { useEffect, useRef, useState } from "react";
import { createMovementTest, getMovementTests } from "../api.js";

const calibrationSeconds = 3;
const durationSeconds = 10;
const smoothingWindow = 5;

function classifyScore(score) {
  if (score < 34) return "Low";
  if (score < 67) return "Moderate";
  return "High";
}

function calculateConfidence(flags, sampleCount) {
  if (flags.length === 0 && sampleCount > 90) return "High";
  if (flags.length <= 1 && sampleCount > 45) return "Medium";
  return "Low";
}

function getQualityText(flag) {
  const labels = {
    "too-dark": "Lighting was low",
    "no-movement": "Very little movement was detected",
    "camera-shake": "Camera or full-frame movement affected the test"
  };

  return labels[flag] || flag;
}

function explainResult(result) {
  const factors =
    result.qualityFlags.length > 0
      ? result.qualityFlags.map(getQualityText).join(", ")
      : "Stable lighting and limited camera shake supported the score.";

  return `Movement score ${result.score}/100. Tremor level: ${result.tremorLevel}. Confidence: ${result.confidence}. What affected the score: ${factors}`;
}

function formatDate(value) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(new Date(value));
}

export default function MovementTest() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const animationRef = useRef(null);
  const previousRoiFrameRef = useRef(null);
  const previousFullFrameRef = useRef(null);
  const phaseRef = useRef("idle");
  const phaseStartRef = useRef(null);
  const baselineRef = useRef(0);
  const calibrationSamplesRef = useRef([]);
  const movementSamplesRef = useRef([]);
  const smoothedSamplesRef = useRef([]);
  const brightnessSamplesRef = useRef([]);
  const fullFrameMotionRef = useRef([]);

  const [cameraReady, setCameraReady] = useState(false);
  const [phase, setPhase] = useState("idle");
  const [secondsLeft, setSecondsLeft] = useState(durationSeconds);
  const [liveMovement, setLiveMovement] = useState(0);
  const [result, setResult] = useState(null);
  const [tests, setTests] = useState([]);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");

  const isRunning = phase === "calibrating" || phase === "recording";
  const statusLabel = phase === "calibrating" ? "Calibrating" : phase === "recording" ? "Recording" : phase === "complete" ? "Complete" : "Ready";

  async function loadTests() {
    setTests(await getMovementTests());
  }

  useEffect(() => {
    loadTests();

    return () => {
      cancelAnimationFrame(animationRef.current);
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  async function startCamera() {
    setError("");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 960 },
          height: { ideal: 540 }
        },
        audio: false
      });

      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      setCameraReady(true);
    } catch (_err) {
      setError("Camera access was blocked or unavailable. Allow webcam access to run the movement test.");
    }
  }

  function setTestPhase(nextPhase) {
    phaseRef.current = nextPhase;
    setPhase(nextPhase);
  }

  function stopCamera() {
    cancelAnimationFrame(animationRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    previousRoiFrameRef.current = null;
    previousFullFrameRef.current = null;
    setCameraReady(false);
    setTestPhase("idle");
  }

  function getRoi(width, height) {
    const roiWidth = Math.floor(width * 0.42);
    const roiHeight = Math.floor(height * 0.5);
    return {
      x: Math.floor((width - roiWidth) / 2),
      y: Math.floor((height - roiHeight) / 2),
      width: roiWidth,
      height: roiHeight
    };
  }

  function calculateMotion(current, previous, step = 16) {
    if (!previous) {
      return { motion: 0, brightness: 0 };
    }

    let changedPixels = 0;
    let totalDifference = 0;
    let brightness = 0;
    let sampledPixels = 0;

    for (let index = 0; index < current.data.length; index += step) {
      const red = current.data[index];
      const green = current.data[index + 1];
      const blue = current.data[index + 2];
      const difference = (Math.abs(red - previous.data[index]) + Math.abs(green - previous.data[index + 1]) + Math.abs(blue - previous.data[index + 2])) / 3;

      brightness += (red + green + blue) / 3;
      sampledPixels += 1;

      if (difference > 18) {
        changedPixels += 1;
        totalDifference += difference;
      }
    }

    const motionRatio = sampledPixels > 0 ? changedPixels / sampledPixels : 0;
    const averageDifference = changedPixels > 0 ? totalDifference / changedPixels : 0;

    return {
      motion: motionRatio * averageDifference,
      brightness: sampledPixels > 0 ? brightness / sampledPixels : 0
    };
  }

  function smoothMotion(value) {
    const recent = movementSamplesRef.current.slice(-smoothingWindow);
    const smoothed = recent.length > 0 ? recent.reduce((sum, sample) => sum + sample, 0) / recent.length : value;
    smoothedSamplesRef.current.push(smoothed);
    return smoothed;
  }

  function analyzeFrame() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const currentPhase = phaseRef.current;

    if (!video || !canvas || currentPhase === "idle" || currentPhase === "complete" || video.videoWidth === 0) {
      return;
    }

    const context = canvas.getContext("2d", { willReadFrequently: true });
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    const roi = getRoi(canvas.width, canvas.height);
    const currentRoi = context.getImageData(roi.x, roi.y, roi.width, roi.height);
    const currentFull = context.getImageData(0, 0, canvas.width, canvas.height);
    const roiMetrics = calculateMotion(currentRoi, previousRoiFrameRef.current, 16);
    const fullMetrics = calculateMotion(currentFull, previousFullFrameRef.current, 64);

    previousRoiFrameRef.current = currentRoi;
    previousFullFrameRef.current = currentFull;

    const elapsed = (performance.now() - phaseStartRef.current) / 1000;

    if (currentPhase === "calibrating") {
      setSecondsLeft(Math.max(0, Math.ceil(calibrationSeconds - elapsed)));
      if (roiMetrics.motion > 0) calibrationSamplesRef.current.push(roiMetrics.motion);
      if (roiMetrics.brightness > 0) brightnessSamplesRef.current.push(roiMetrics.brightness);

      if (elapsed >= calibrationSeconds) {
        const samples = calibrationSamplesRef.current;
        baselineRef.current = samples.length > 0 ? samples.reduce((sum, sample) => sum + sample, 0) / samples.length : 0;
        previousRoiFrameRef.current = null;
        previousFullFrameRef.current = null;
        phaseStartRef.current = performance.now();
        setSecondsLeft(durationSeconds);
        setTestPhase("recording");
      }
    }

    if (currentPhase === "recording") {
      setSecondsLeft(Math.max(0, Math.ceil(durationSeconds - elapsed)));
      const adjustedMotion = Math.max(0, roiMetrics.motion - baselineRef.current);
      movementSamplesRef.current.push(adjustedMotion);
      const smoothed = smoothMotion(adjustedMotion);
      fullFrameMotionRef.current.push(fullMetrics.motion);
      if (roiMetrics.brightness > 0) brightnessSamplesRef.current.push(roiMetrics.brightness);
      setLiveMovement(Math.min(100, Math.round(smoothed * 28)));

      if (elapsed >= durationSeconds) {
        finishRecording();
        return;
      }
    }

    animationRef.current = requestAnimationFrame(analyzeFrame);
  }

  function startTest() {
    if (!cameraReady) return;

    setResult(null);
    setError("");
    setLiveMovement(0);
    setSecondsLeft(calibrationSeconds);
    baselineRef.current = 0;
    calibrationSamplesRef.current = [];
    movementSamplesRef.current = [];
    smoothedSamplesRef.current = [];
    brightnessSamplesRef.current = [];
    fullFrameMotionRef.current = [];
    previousRoiFrameRef.current = null;
    previousFullFrameRef.current = null;
    phaseStartRef.current = performance.now();
    setTestPhase("calibrating");
  }

  function finishRecording() {
    cancelAnimationFrame(animationRef.current);

    const samples = smoothedSamplesRef.current;
    const averageMotion = samples.length > 0 ? samples.reduce((sum, sample) => sum + sample, 0) / samples.length : 0;
    const score = Math.max(0, Math.min(100, Math.round(averageMotion * 28)));
    const tremorLevel = classifyScore(score);
    const averageBrightness =
      brightnessSamplesRef.current.length > 0
        ? brightnessSamplesRef.current.reduce((sum, sample) => sum + sample, 0) / brightnessSamplesRef.current.length
        : 0;
    const averageFullMotion =
      fullFrameMotionRef.current.length > 0
        ? fullFrameMotionRef.current.reduce((sum, sample) => sum + sample, 0) / fullFrameMotionRef.current.length
        : 0;

    const qualityFlags = [];
    if (averageBrightness > 0 && averageBrightness < 45) qualityFlags.push("too-dark");
    if (score < 5) qualityFlags.push("no-movement");
    if (averageFullMotion > Math.max(2.8, baselineRef.current * 3.5)) qualityFlags.push("camera-shake");

    const confidence = calculateConfidence(qualityFlags, samples.length);
    const nextResult = {
      score,
      tremorLevel,
      confidence,
      qualityFlags,
      durationSeconds,
      timestamp: new Date().toISOString()
    };

    setResult({
      ...nextResult,
      explanation: explainResult(nextResult)
    });
    setSecondsLeft(0);
    setTestPhase("complete");
  }

  useEffect(() => {
    if (phase === "calibrating" || phase === "recording") {
      animationRef.current = requestAnimationFrame(analyzeFrame);
    }
  }, [phase]);

  async function saveResult() {
    if (!result) return;

    await createMovementTest({
      score: result.score,
      tremorLevel: result.tremorLevel,
      confidence: result.confidence,
      qualityFlags: result.qualityFlags,
      durationSeconds: result.durationSeconds,
      timestamp: result.timestamp,
      notes
    });
    setNotes("");
    await loadTests();
  }

  return (
    <div className="page-stack">
      <header className="page-header movement-hero">
        <div>
          <p className="eyebrow">Computer vision</p>
          <h2>Movement Test</h2>
          <p>Use your webcam to estimate hand movement intensity inside a fixed guide box after a 3-second still-hand calibration.</p>
        </div>
        <div className="status-card">
          <span>Test flow</span>
          <strong>Calibrate then record</strong>
        </div>
      </header>

      <section className="movement-grid">
        <div className="panel movement-panel webcam-card">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Webcam test</p>
              <h2>Hold hand in guide box</h2>
            </div>
            <span>{statusLabel}{isRunning ? ` · ${secondsLeft}s` : ""}</span>
          </div>

          <div className="test-status-row">
            <span className={`test-status ${phase}`}>{statusLabel}</span>
            <span>Live movement: {liveMovement}/100</span>
          </div>

          <div className="camera-frame">
            <video ref={videoRef} playsInline muted />
            <canvas ref={canvasRef} aria-hidden="true" />
            <div className="hand-guide">
              <span>{phase === "calibrating" ? "Keep hand still" : "Place hand here"}</span>
            </div>
            {!cameraReady && (
              <div className="camera-placeholder">
                <strong>Camera preview</strong>
                <p>Start the webcam to begin ROI-based movement tracking.</p>
              </div>
            )}
          </div>

          {phase === "calibrating" && (
            <div className="calibration-note">
              Keep your hand still and centered while the app measures camera noise and lighting.
            </div>
          )}

          {error && <p className="error-text">{error}</p>}

          <div className="button-group movement-actions">
            {!cameraReady ? (
              <button onClick={startCamera}>Start webcam</button>
            ) : (
              <button className="secondary" onClick={stopCamera}>Stop webcam</button>
            )}
            <button onClick={startTest} disabled={!cameraReady || isRunning}>
              {isRunning ? statusLabel : "Start calibrated test"}
            </button>
          </div>

          <p className="safety-note">
            This is not a diagnosis. Movement tracking is for symptom journaling and should be discussed with a licensed clinician.
          </p>
        </div>

        <aside className="panel result-panel result-card">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Result</p>
              <h2>Movement score</h2>
            </div>
          </div>

          {result ? (
            <>
              <div className={`score-ring level-${result.tremorLevel.toLowerCase()}`}>
                <strong>{result.score}</strong>
                <span>/100</span>
              </div>
              <div className="result-summary">
                <span>Tremor level</span>
                <strong>{result.tremorLevel}</strong>
                <p><b className={`confidence-badge confidence-${result.confidence.toLowerCase()}`}>{result.confidence} confidence</b></p>
                <p>{result.explanation}</p>
              </div>
              <div className="quality-list">
                <span>Quality checks</span>
                {result.qualityFlags.length > 0 ? (
                  <ul>
                    {result.qualityFlags.map((flag) => <li key={flag}>{getQualityText(flag)}</li>)}
                  </ul>
                ) : (
                  <p>No major quality issues detected.</p>
                )}
              </div>
              <label>
                Notes
                <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows="3" placeholder="Medication timing, fatigue, stress, or context" />
              </label>
              <button onClick={saveResult}>Save result</button>
            </>
          ) : (
            <div className="empty-state compact">
              <span>Awaiting test</span>
              <h3>No result yet</h3>
              <p>Start the webcam, hold your hand still during calibration, then keep it inside the guide box for the 10-second recording.</p>
            </div>
          )}
        </aside>
      </section>

      <section className="panel movement-history-panel">
        <div className="section-heading">
          <div>
            <p className="eyebrow">History</p>
            <h2>Recent movement tests</h2>
          </div>
          <span>{tests.length} saved</span>
        </div>
        <div className="movement-history">
          {tests.map((test) => (
            <article className="movement-history-item" key={test._id}>
              <div>
                <strong>{test.score}/100</strong>
                <p>
                  {test.tremorLevel} · {test.confidence || "Medium"} confidence · {test.durationSeconds}s · {formatDate(test.timestamp)}
                </p>
              </div>
              {test.notes && <p>{test.notes}</p>}
            </article>
          ))}
          {tests.length === 0 && (
            <div className="empty-state compact">
              <span>Movement history</span>
              <h3>No saved tests</h3>
              <p>Saved movement tests will appear here and in the weekly report.</p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
