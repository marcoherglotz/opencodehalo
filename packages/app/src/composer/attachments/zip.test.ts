import { expect, test } from "bun:test"
import { attachmentMime } from "./attachments"
import { archiveSkip, extractZip, isArchiveName, isHiddenPath, MAX_ZIP_BYTES, prefilter, uniqueName } from "./zip"

test("classifies archive names", () => {
  expect(isArchiveName("archive.zip")).toBe(true)
  expect(isArchiveName("bundle.TGZ")).toBe(true)
  expect(isArchiveName("notes.txt")).toBe(false)
  expect(isArchiveName("zip")).toBe(false)
})

test("reports hidden paths and macOS resources", () => {
  expect(isHiddenPath(".DS_Store")).toBe(true)
  expect(isHiddenPath("docs/.env")).toBe(true)
  expect(isHiddenPath("__MACOSX/._report.pdf")).toBe(true)
  expect(isHiddenPath("docs/report.pdf")).toBe(false)
})

test("keeps flattened names apart", () => {
  const taken = new Set<string>()
  expect(uniqueName("report.pdf", taken)).toBe("report.pdf")
  taken.add("report.pdf")
  expect(uniqueName("report.pdf", taken)).toBe("report (1).pdf")
  taken.add("report (1).pdf")
  expect(uniqueName("report.pdf", taken)).toBe("report (2).pdf")
  expect(uniqueName("LICENSE", taken)).toBe("LICENSE")
})

test("prefilters hidden entries, nested archives and empty files", () => {
  expect(prefilter({ path: "docs/.env", size: 4 })).toEqual({ path: "docs/.env", reason: "unrecognized" })
  expect(prefilter({ path: "inner.zip", size: 4 })).toEqual({ path: "inner.zip", reason: "nested-archive" })
  expect(prefilter({ path: "empty.md", size: 0 })).toEqual({ path: "empty.md", reason: "empty" })
  expect(prefilter({ path: "docs/report.md", size: 4 })).toBeUndefined()
})

test("skips archives above the size limit before reading a byte", () => {
  expect(archiveSkip({ name: "huge.zip", size: MAX_ZIP_BYTES + 1 })).toEqual({ path: "huge.zip", reason: "too-large" })
  expect(archiveSkip({ name: "exact.zip", size: MAX_ZIP_BYTES })).toBeUndefined()
})

test("extracts recognized entries and reports the rest", async () => {
  // zip.js reads entries through WritableStreams that happy-dom ships as read-only stubs, so the
  // extraction path only runs in a real browser; the bun run covers the pure decision logic.
  if ("happyDOM" in globalThis) return

  const { readFile } = await import("node:fs/promises")
  const bytes = await readFile(new URL("./fixtures/bundle.zip", import.meta.url))
  const archive = new File([bytes], "bundle.zip", { type: "application/zip" })

  const extraction = await extractZip(archive, attachmentMime)

  expect(extraction.files.map((file) => file.name)).toEqual(["report.md"])
  expect(extraction.files[0].type).toBe("text/plain")
  expect(extraction.skipped).toEqual([
    { path: "docs/.env", reason: "unrecognized" },
    { path: "empty.txt", reason: "empty" },
    { path: "blob.dat", reason: "unrecognized" },
    { path: "inner.zip", reason: "nested-archive" },
  ])
})
