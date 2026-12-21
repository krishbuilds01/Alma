"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  AlertCircle,
  VideoOff,
} from "lucide-react";

interface LiveFaceCaptureProps {
  capturedPreviewUrl: string | null;
  onCapture: (file: File | null, previewUrl: string | null) => void;
}

export function LiveFaceCapture({
  capturedPreviewUrl,
  onCapture,
}: LiveFaceCaptureProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraState, setCameraState] = useState<
    "idle" | "starting" | "streaming" | "captured" | "error"
  >(capturedPreviewUrl ? "captured" : "idle");
  const [cameraError, setCameraError] = useState<string | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopStream();
    };
  }, [stopStream]);

  async function startCamera() {
    setCameraError(null);
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraState("error");
      setCameraError(
        "Live camera access is not supported in this browser. Please use a modern browser with a webcam."
      );
      return;
    }

    setCameraState("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 720 },
          height: { ideal: 540 },
        },
        audio: false,
      });

      streamRef.current = stream;
      setCameraState("streaming");

      // Attach stream after state updates so the <video> element is mounted
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      });
    } catch (err) {
      stopStream();
      setCameraState("error");
      const message =
        err instanceof Error && err.name === "NotAllowedError"
          ? "Camera permission was denied. Please allow camera access in your browser settings and try again."
          : "Unable to access your camera. Ensure no other app is using it and retry.";
      setCameraError(message);
    }
  }

  function capturePhoto() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    const width = video.videoWidth || 640;
    const height = video.videoHeight || 480;
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Mirror horizontally to match selfie preview
    ctx.save();
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, width, height);
    ctx.restore();

    const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setCameraError("Failed to capture photo. Please try again.");
          return;
        }
        const file = new File([blob], `live-face-capture-${Date.now()}.jpg`, {
          type: "image/jpeg",
        });
        stopStream();
        setCameraState("captured");
        onCapture(file, dataUrl);
      },
      "image/jpeg",
      0.88
    );
  }

  function handleRetake() {
    onCapture(null, null);
    void startCamera();
  }

  return (
    <div className="rounded-xl border border-[#E6DDD0] bg-parchment/60 p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-deep flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-primary-700" aria-hidden="true" />
            <span>Live camera face check *</span>
          </p>
          <p className="text-[11px] text-body mt-0.5">
            Capture a live photo so your institution officer can verify your identity against your ID proof.
          </p>
        </div>
        {cameraState === "captured" && (
          <span className="alma-pop-in inline-flex items-center gap-1 text-xs font-semibold text-primary-700 shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Captured</span>
          </span>
        )}
      </div>

      {/* Hidden canvas for frame extraction */}
      <canvas ref={canvasRef} className="hidden" />

      {cameraError && (
        <div className="alma-step-enter flex items-start gap-2 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-800">
          <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{cameraError}</span>
        </div>
      )}

      {cameraState === "idle" || cameraState === "error" ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#D3C6B4] bg-white py-6 px-4 text-center">
          <div className="w-10 h-10 rounded-full bg-parchment flex items-center justify-center text-deep mb-2">
            {cameraState === "error" ? (
              <VideoOff className="w-5 h-5 text-rose-600" aria-hidden="true" />
            ) : (
              <Camera className="w-5 h-5" aria-hidden="true" />
            )}
          </div>
          <p className="text-xs font-medium text-deep">
            {cameraState === "error"
              ? "Camera unavailable"
              : "Position your face clearly in good lighting"}
          </p>
          <p className="text-[11px] text-body mt-0.5 mb-3">
            Live webcam capture only — file uploads are disabled for verification.
          </p>
          <button
            type="button"
            onClick={startCamera}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-deep hover:bg-plum text-white text-xs font-semibold active:scale-95"
          >
            <Camera className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{cameraState === "error" ? "Retry camera" : "Start live camera"}</span>
          </button>
        </div>
      ) : cameraState === "starting" ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-[#E6DDD0] bg-white py-8 text-body">
          <Loader2 className="w-5 h-5 animate-spin mb-2" aria-hidden="true" />
          <span className="text-xs font-medium">Starting camera...</span>
        </div>
      ) : cameraState === "streaming" ? (
        <div className="alma-step-enter space-y-3">
          <div className="relative overflow-hidden rounded-xl border border-[#D3C6B4] bg-deep aspect-[4/3] max-h-60 mx-auto">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover -scale-x-100"
            />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-32 h-40 rounded-full border-2 border-dashed border-white/70 shadow-[0_0_0_9999px_rgba(34,20,43,0.28)]" />
            </div>
          </div>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                stopStream();
                setCameraState("idle");
              }}
              className="px-3 py-1.5 rounded-lg border border-[#DED4C5] bg-white hover:bg-parchment text-xs font-medium text-deep active:scale-95"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={capturePhoto}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold shadow-xs active:scale-95"
            >
              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Capture live photo</span>
            </button>
          </div>
        </div>
      ) : (
        capturedPreviewUrl && (
          <div className="alma-step-enter flex items-center justify-between gap-3 rounded-xl border border-primary-300 bg-white p-2.5">
            <div className="flex items-center gap-3 min-w-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={capturedPreviewUrl}
                alt="Captured live face"
                className="w-14 h-14 rounded-lg object-cover border border-[#E6DDD0] shrink-0"
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-deep">Live photo ready</p>
                <p className="text-[11px] text-body">
                  Sent directly to your institution officer
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleRetake}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DED4C5] bg-parchment hover:bg-parchment-strong text-xs font-medium text-deep shrink-0 active:scale-95"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              <span>Retake</span>
            </button>
          </div>
        )
      )}
    </div>
  );
}
