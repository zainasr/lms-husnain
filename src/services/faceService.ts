import { FaceDetectionResponse, FaceVerificationResponse } from "../types/auth";

const FACE_SERVICE_URL =
  process.env.FACE_SERVICE_URL || "http://localhost:8000";

export class FaceService {
  static async detectFace(imageBuffer: Buffer): Promise<FaceDetectionResponse> {
    try {
      const formData = new FormData();
      const blob = new Blob([imageBuffer], { type: "image/jpeg" });
      formData.append("image", blob, "image.jpg");

      const response = await fetch(`${FACE_SERVICE_URL}/detect-face`, {
        method: "POST",
        body: formData,
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const data = (await response.json()) as FaceDetectionResponse;

      console.log("Python service response:", data);

      return {
        success: data.success,
        embedding: data.embedding,
        confidence: data.confidence,
        message: data.message,
      };
    } catch (error) {
      console.error("Face detection error:", error);
      return { success: false, message: "Face detection failed" };
    }
  }

  static async compareFaces(
    embedding1: number[],
    embedding2: number[]
  ): Promise<FaceDetectionResponse> {
    try {
      const response = await fetch(`${FACE_SERVICE_URL}/compare-faces`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ embedding1, embedding2 }),
        signal: AbortSignal.timeout(5000),
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const data = (await response.json()) as {
        similarity: number;
        message: string;
        confidence: number;
      };

      return {
        success: true,
        confidence: data.confidence,
        message: data.message,
      };
    } catch (error) {
      console.error("Face comparison error:", error);
      return { success: false, message: "Face comparison failed" };
    }
  }

  static async verifyFace(
    imageBuffer: Buffer,
    storedEmbedding: number[]
  ): Promise<FaceVerificationResponse> {
    try {
      const formData = new FormData();
      const blob = new Blob([imageBuffer], { type: "image/jpeg" });
      formData.append("image", blob, "image.jpg");

      // Send stored embedding as a file in form-data
      const embeddingBlob = new Blob([JSON.stringify(storedEmbedding)], {
        type: "application/json",
      });
      formData.append("stored_embedding", embeddingBlob, "embedding.json");

      console.log("Form data prepared with image and embedding");

      const response = await fetch(`${FACE_SERVICE_URL}/verify-face`, {
        method: "POST",
        body: formData,
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const data = (await response.json()) as FaceVerificationResponse;

      return {
        success: data.success,
        similarity: data.similarity,
        is_match: data.is_match,
        confidence: data.confidence,
        message: data.message,
      };
    } catch (error) {
      console.error("Face verification error:", error);
      return {
        success: false,
        similarity: 0,
        is_match: false,
        confidence: 0,
        message: "Face verification failed",
      };
    }
  }
}
