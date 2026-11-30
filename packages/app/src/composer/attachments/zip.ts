/** Largest archive the composer expands, and the most bytes it materializes from one in total. */
export const MAX_ZIP_BYTES = 64 * 1024 * 1024

export type ZipSkipReason = "too-large" | "unrecognized" | "nested-archive" | "empty" | "over-limit"

export type SkippedZipEntry = { path: string; reason: ZipSkipReason }

export type ZipOutcome = { archive: string; added: number; skipped: SkippedZipEntry[] }

const archiveExtensions = new Set(["zip", "gz", "tgz", "bz2", "xz", "tar", "7z", "rar"])

/** Archives inside an archive are reported instead of expanded again. */
export function isArchiveName(name: string) {
  const index = name.lastIndexOf(".")
  return index > 0 && archiveExtensions.has(name.slice(index + 1).toLowerCase())
}

/** Dotfiles and macOS resource forks (including their `__MACOSX` folder) are never attachments. */
export function isHiddenPath(path: string) {
  const segments = path.split("/")
  return segments[segments.length - 1]?.startsWith(".") === true || segments[0] === "__MACOSX"
}

/** Keeps `report.pdf` and `v2/report.pdf` apart by suffixing duplicates: `report (1).pdf`. */
export function uniqueName(name: string, taken: Set<string>) {
  const dot = name.lastIndexOf(".")
  const stem = dot > 0 ? name.slice(0, dot) : name
  const suffix = dot > 0 ? name.slice(dot) : ""
  let candidate = name
  for (let duplicate = 1; taken.has(candidate); duplicate++)
    candidate = dot > 0 ? `${stem} (${duplicate})${suffix}` : `${name} (${duplicate})`
  return candidate
}

/**
 * Settles an entry from its metadata alone, so skipped bytes are never read: hidden files and
 * nested archives are reported, empty entries are dropped, and `undefined` means the entry must
 * be read and classified before it can be judged.
 */
export function prefilter(entry: { path: string; size: number }): SkippedZipEntry | undefined {
  if (isHiddenPath(entry.path)) return { path: entry.path, reason: "unrecognized" }
  if (isArchiveName(entry.path)) return { path: entry.path, reason: "nested-archive" }
  if (entry.size === 0) return { path: entry.path, reason: "empty" }
  return undefined
}

/** The archive-level skip that ends extraction before a single byte is read. */
export function archiveSkip(file: { name: string; size: number }): SkippedZipEntry | undefined {
  return file.size > MAX_ZIP_BYTES ? { path: file.name, reason: "too-large" } : undefined
}

/**
 * Reads the entries of a zip archive and keeps only the files the system recognizes: every entry
 * the composer can name a mime for (see `attachmentMime`), up to `MAX_ZIP_BYTES` in total. Bytes
 * are read per entry and only while the budget lasts, so a decompressed giant never materializes
 * more than the limit; a password-protected entry makes the whole extraction fail.
 */
export async function extractZip(file: File, classify: (file: File) => Promise<string>) {
  const skip = archiveSkip(file)
  if (skip) return { files: [] as File[], skipped: [skip] }

  const { BlobReader, BlobWriter, ZipReader } = await import("@zip.js/zip.js")
  const reader = new ZipReader(new BlobReader(file))
  const files: File[] = []
  const skipped: SkippedZipEntry[] = []
  const taken = new Set<string>()
  let read = 0

  try {
    for (const entry of await reader.getEntries()) {
      const path = entry.filename.replace(/\\/g, "/")
      if (entry.directory) continue
      const name = path.split("/").pop() ?? path
      const pre = prefilter({ path, size: entry.uncompressedSize ?? 0 })
      const size = entry.uncompressedSize ?? 0
      if (pre) {
        skipped.push(pre)
        continue
      }
      if (read + size > MAX_ZIP_BYTES) {
        skipped.push({ path, reason: "over-limit" })
        continue
      }
      read += size
      const blob: Blob = await entry.getData!(new BlobWriter())
      const mime = await classify(new File([blob], name))
      if (mime === "application/octet-stream") {
        skipped.push({ path, reason: "unrecognized" })
        continue
      }
      const unique = uniqueName(name, taken)
      taken.add(unique)
      files.push(new File([blob], unique, { type: mime }))
    }
  } finally {
    await reader.close()
  }

  return { files, skipped }
}
