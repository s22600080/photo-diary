import { Platform } from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import * as Location from "expo-location";
import { getApiBaseUrl } from "@/constants/oauth";

export interface PickedPhotoDraft {
  previewUri: string;
  imageBase64: string;
  mimeType: string;
  width?: number;
  height?: number;
  takenAt: number;
  place: string;
  lat: number | null;
  lng: number | null;
}

/**
 * Resolves a stored photo URL for the current platform:
 * - Web Preview: keeps `/manus-storage/...` relative so the platform gateway resolves it cleanly.
 * - Native (iOS / Android): prefixes `/manus-storage/...` with the API server origin.
 * - Signed HTTPS URLs, local `file://` URIs, and `data:` URIs pass through unchanged.
 */
export function resolvePhotoUri(uri: string): string {
  if (!uri) return "";
  if (
    uri.startsWith("http://") ||
    uri.startsWith("https://") ||
    uri.startsWith("file://") ||
    uri.startsWith("content://") ||
    uri.startsWith("data:") ||
    uri.startsWith("blob:")
  ) {
    return uri;
  }
  if (uri.startsWith("/manus-storage/")) {
    if (Platform.OS === "web") {
      return uri;
    }
    const base = getApiBaseUrl();
    return base ? `${base}${uri}` : uri;
  }
  return uri;
}

/**
 * Parses standard EXIF DateTimeOriginal ("YYYY:MM:DD HH:MM:SS") to epoch ms.
 */
export function parseExifTimestamp(exif?: Record<string, unknown> | null): number | null {
  if (!exif) return null;
  const raw =
    (exif.DateTimeOriginal as string | undefined) ??
    (exif.DateTimeDigitized as string | undefined) ??
    (exif.DateTime as string | undefined);
  if (typeof raw !== "string") return null;
  const m = raw.match(/^(\d{4}):(\d{2}):(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const dt = new Date(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
    Number(m[6]),
  );
  const ms = dt.getTime();
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

async function tryGetCurrentPlace(): Promise<{
  place: string;
  lat: number | null;
  lng: number | null;
}> {
  if (Platform.OS === "web") {
    return { place: "", lat: null, lng: null };
  }
  try {
    const existing = await Location.getForegroundPermissionsAsync();
    if (existing.status !== "granted") {
      return { place: "", lat: null, lng: null };
    }
    const pos = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    const lat = pos.coords.latitude;
    const lng = pos.coords.longitude;
    const geo = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
    const first = geo[0];
    if (!first) return { place: "", lat, lng };
    const parts = [first.district || first.subregion || first.city, first.street || first.name]
      .filter((v): v is string => Boolean(v && v.trim()))
      .slice(0, 2);
    return {
      place: parts.join(" ").trim(),
      lat,
      lng,
    };
  } catch {
    return { place: "", lat: null, lng: null };
  }
}

async function webUriToBase64Jpeg(
  uri: string,
  maxDimension = 1600,
): Promise<{ base64: string; width: number; height: number; mimeType: string; dataUri: string }> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      let w = img.naturalWidth || img.width || 1080;
      let h = img.naturalHeight || img.height || 1350;
      if (w > maxDimension || h > maxDimension) {
        const scale = maxDimension / Math.max(w, h);
        w = Math.round(w * scale);
        h = Math.round(h * scale);
      }
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("이미지 처리를 시작하지 못했어요."));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const dataUri = canvas.toDataURL("image/jpeg", 0.84);
      const base64 = dataUri.replace(/^data:image\/jpeg;base64,/, "");
      resolve({ base64, width: w, height: h, mimeType: "image/jpeg", dataUri });
    };
    img.onerror = () => reject(new Error("사진을 불러오지 못했어요."));
    img.src = uri;
  });
}

export type PickPhotoResult =
  | { status: "ok"; draft: PickedPhotoDraft }
  | { status: "cancelled" }
  | { status: "error"; message: string };

/**
 * Launches either the device camera or photo library, optimizes the image to JPEG (<=1600px),
 * extracts EXIF timestamp/GPS when present, and returns a ready-to-save draft.
 */
export async function pickDiaryPhoto(source: "camera" | "library"): Promise<PickPhotoResult> {
  try {
    if (source === "camera" && Platform.OS !== "web") {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        return {
          status: "error",
          message: "카메라 접근 권한이 필요해요. 기기 설정에서 카메라 권한을 허용해 주세요.",
        };
      }
    } else if (source === "library" && Platform.OS !== "web") {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        return {
          status: "error",
          message: "사진 앨범 접근 권한이 필요해요. 기기 설정에서 사진 권한을 허용해 주세요.",
        };
      }
    }

    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: ["images"],
      allowsEditing: false,
      quality: 0.9,
      exif: true,
      base64: Platform.OS === "web",
    };

    const result =
      source === "camera"
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);

    if (result.canceled || !result.assets || result.assets.length === 0) {
      return { status: "cancelled" };
    }

    const asset = result.assets[0];
    const takenAt = parseExifTimestamp(asset.exif) ?? Date.now();

    let lat: number | null = null;
    let lng: number | null = null;
    let place = "";

    if (asset.exif) {
      const exifLat = asset.exif.GPSLatitude;
      const exifLng = asset.exif.GPSLongitude;
      if (typeof exifLat === "number" && typeof exifLng === "number") {
        lat = exifLat;
        lng = exifLng;
      }
    }

    if (source === "camera" && !place) {
      const loc = await tryGetCurrentPlace();
      if (loc.place) place = loc.place;
      if (lat == null && loc.lat != null) lat = loc.lat;
      if (lng == null && loc.lng != null) lng = loc.lng;
    }

    if (Platform.OS === "web") {
      try {
        const processed = await webUriToBase64Jpeg(asset.uri, 1600);
        return {
          status: "ok",
          draft: {
            previewUri: processed.dataUri,
            imageBase64: processed.base64,
            mimeType: processed.mimeType,
            width: processed.width,
            height: processed.height,
            takenAt,
            place,
            lat,
            lng,
          },
        };
      } catch {
        const fallbackBase64 = asset.base64 ?? "";
        if (!fallbackBase64) {
          return { status: "error", message: "선택한 사진을 처리하지 못했어요." };
        }
        const mime = asset.mimeType || "image/jpeg";
        return {
          status: "ok",
          draft: {
            previewUri: `data:${mime};base64,${fallbackBase64}`,
            imageBase64: fallbackBase64,
            mimeType: mime,
            width: asset.width,
            height: asset.height,
            takenAt,
            place,
            lat,
            lng,
          },
        };
      }
    }

    // Native: resize to max 1600px width and convert to JPEG with base64 for fast, clean upload
    const actions: ImageManipulator.Action[] = [];
    if (asset.width && asset.width > 1600) {
      actions.push({ resize: { width: 1600 } });
    }
    const manipulated = await ImageManipulator.manipulateAsync(asset.uri, actions, {
      compress: 0.82,
      format: ImageManipulator.SaveFormat.JPEG,
      base64: true,
    });

    if (!manipulated.base64) {
      return { status: "error", message: "사진 데이터를 읽지 못했어요." };
    }

    return {
      status: "ok",
      draft: {
        previewUri: manipulated.uri,
        imageBase64: manipulated.base64,
        mimeType: "image/jpeg",
        width: manipulated.width,
        height: manipulated.height,
        takenAt,
        place,
        lat,
        lng,
      },
    };
  } catch (err) {
    console.error("[Media] pickDiaryPhoto failed:", err);
    return {
      status: "error",
      message:
        source === "camera"
          ? "카메라를 열지 못했어요. 앨범에서 사진을 골라 보세요."
          : "사진을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.",
    };
  }
}

export async function requestLocationPlace(): Promise<{
  place: string;
  lat: number | null;
  lng: number | null;
  error?: string;
}> {
  if (Platform.OS === "web") {
    return { place: "", lat: null, lng: null, error: "웹 미리보기에서는 직접 장소를 입력해 주세요." };
  }
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) {
      return { place: "", lat: null, lng: null, error: "위치 권한이 허용되지 않았어요." };
    }
    const pos = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    const lat = pos.coords.latitude;
    const lng = pos.coords.longitude;
    const geo = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
    const first = geo[0];
    const parts = first
      ? [first.district || first.subregion || first.city, first.street || first.name]
          .filter((v): v is string => Boolean(v && v.trim()))
          .slice(0, 2)
      : [];
    return {
      place: parts.join(" ").trim() || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
      lat,
      lng,
    };
  } catch {
    return { place: "", lat: null, lng: null, error: "현재 위치를 찾지 못했어요." };
  }
}
