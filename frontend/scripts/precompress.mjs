import fs from "node:fs"
import path from "node:path"
import zlib from "node:zlib"

const explicitArg = process.argv[2]
const distDir = path.resolve(process.cwd(), explicitArg || "dist")
const minBytes = 512
const minSavingsBytes = 64
const compressibleExts = new Set([
  ".js",
  ".css",
  ".html",
  ".svg",
  ".json",
  ".txt",
  ".xml",
])

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      walk(full, files)
    } else if (entry.isFile()) {
      files.push(full)
    }
  }
  return files
}

function removeIfExists(file) {
  try {
    fs.unlinkSync(file)
  } catch (err) {
    if (err && typeof err === "object" && "code" in err && err.code === "ENOENT") {
      return
    }
    throw err
  }
}

if (!fs.existsSync(distDir)) {
  if (explicitArg) {
    console.error(`[precompress] target directory does not exist: ${distDir}`)
    process.exit(1)
  }
  process.exit(0)
}

let writtenBr = 0
let writtenGz = 0
let rawTotal = 0
let brTotal = 0
let gzTotal = 0

for (const file of walk(distDir)) {
  const ext = path.extname(file).toLowerCase()
  if (ext === ".br" || ext === ".gz") continue
  if (!compressibleExts.has(ext)) {
    removeIfExists(`${file}.br`)
    removeIfExists(`${file}.gz`)
    continue
  }
  const stat = fs.statSync(file)
  if (stat.size < minBytes) {
    removeIfExists(`${file}.br`)
    removeIfExists(`${file}.gz`)
    continue
  }

  const content = fs.readFileSync(file)
  rawTotal += content.length

  const br = zlib.brotliCompressSync(content, {
    params: {
      [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
      [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
      [zlib.constants.BROTLI_PARAM_SIZE_HINT]: content.length,
    },
  })
  if (br.length + minSavingsBytes < content.length) {
    const target = `${file}.br`
    fs.writeFileSync(target, br)
    fs.utimesSync(target, stat.atime, stat.mtime)
    writtenBr += 1
    brTotal += br.length
  } else {
    removeIfExists(`${file}.br`)
    brTotal += content.length
  }

  const gz = zlib.gzipSync(content, { level: 9 })
  if (gz.length + minSavingsBytes < content.length) {
    const target = `${file}.gz`
    fs.writeFileSync(target, gz)
    fs.utimesSync(target, stat.atime, stat.mtime)
    writtenGz += 1
    gzTotal += gz.length
  } else {
    removeIfExists(`${file}.gz`)
    gzTotal += content.length
  }
}

console.log(
  `[precompress] ${writtenBr} .br (${(brTotal / 1024).toFixed(1)} KB) & ${writtenGz} .gz (${(gzTotal / 1024).toFixed(1)} KB) from ${(rawTotal / 1024).toFixed(1)} KB raw`
)
