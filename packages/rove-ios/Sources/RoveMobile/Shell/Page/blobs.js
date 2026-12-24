;(() => {
  const files = new Map()
  const make = URL.createObjectURL.bind(URL)
  const drop = URL.revokeObjectURL.bind(URL)
  URL.createObjectURL = (from) => {
    const url = make(from)
    if (from instanceof Blob) files.set(url, from)
    return url
  }
  URL.revokeObjectURL = (url) => {
    files.delete(url)
    drop(url)
  }
  window.__roveBlobs = {
    of: (url) => files.get(url),
    read: (file) =>
      new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve({ type: file.type, data: reader.result.split(",")[1] ?? "" })
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(file)
      }),
  }
})()
