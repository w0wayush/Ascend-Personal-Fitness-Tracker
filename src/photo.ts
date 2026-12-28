// Camera photos are re-encoded on the device before saving: smaller backups, faster saves, and the
// camera's location metadata is dropped. Small PNG files are kept as they are.
const LIMIT = 40 * 1024 * 1024,
  EDGE = 1600;
const asDataUrl = (file: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(Error("Could not read photo"));
    r.readAsDataURL(file);
  });
export async function preparePhoto(file: File) {
  if (
    file.size > LIMIT ||
    !["image/jpeg", "image/png", "image/webp"].includes(file.type)
  )
    throw Error("Choose a JPEG, PNG or WebP image under 40 MB.");
  if (file.type === "image/png" && file.size < 500000) return asDataUrl(file);
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw Error("This photo could not be opened. Choose another image.");
    });
    const scale = Math.min(
        1,
        EDGE / Math.max(img.naturalWidth, img.naturalHeight),
      ),
      canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const out = canvas.toDataURL("image/jpeg", 0.86);
    if (!out.startsWith("data:image/jpeg"))
      throw Error("This photo could not be prepared. Choose another image.");
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}
