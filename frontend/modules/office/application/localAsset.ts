// Derived, identifiable media live outside the portable company document.
// The database has a single primary key and each operation owns its connection.
export function localAsset<T>(dbName: string, table: string, id: string, write?: T | null) {
  return new Promise<T | undefined>((resolve, reject) => {
    const open = indexedDB.open(dbName, 1)
    open.onupgradeneeded = () => open.result.createObjectStore(table)
    open.onerror = () => reject(open.error)
    let blocked = false
    open.onblocked = () => {
      blocked = true
      reject(Error('blocked'))
    }
    open.onsuccess = () => {
      const db = open.result
      try {
        if (blocked) return
        const tx = db.transaction(table, write === undefined ? 'readonly' : 'readwrite')
        const store = tx.objectStore(table)
        const get = write === undefined ? store.get(id) : undefined
        if (write === null) store.delete(id)
        else if (write) store.put(write, id)
        tx.oncomplete = () => resolve(get?.result)
        tx.onabort = () => reject(tx.error)
      } catch (e) {
        reject(e)
      } finally {
        db.close()
      }
    }
  })
}
