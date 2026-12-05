function decodeHtml(bytes, contentType) {
  const utf8 = new TextDecoder('utf-8', {fatal:true})
  const prefix = Buffer.from(bytes.subarray(0, 4096)).toString('latin1')
  const charset = /charset\s*=\s*["']?([\w.-]+)/i
  const declared = contentType?.match(charset)?.[1]
    || prefix.match(/<meta\b[^>]*\bcharset\s*=\s*["']?([\w.-]+)/i)?.[1]
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)
    return new TextDecoder().decode(bytes)
  if (declared) {
    try { return new TextDecoder(declared, {fatal:true}).decode(bytes) } catch {}
  }
  try { return utf8.decode(bytes) } catch {
    return new TextDecoder('windows-1251').decode(bytes)
  }
}

module.exports={decodeHtml}
