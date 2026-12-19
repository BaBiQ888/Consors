import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { check, short, MiB } from '../domain/cloud.mjs'
const lifetime = 12 * 60 * 60 * 1000
const identifier = () => randomBytes(16).toString('hex')
const digest = (s) => createHash('sha256').update(s).digest('hex')
const derive = promisify(scrypt)
const params = { N: 32768, r: 8, p: 3, maxmem: 64 * MiB }
function credentials({ username, password }) {
  check(typeof username === 'string' && username.length <= 128, 400, '请检查账号。')
  const display = username.normalize('NFKC').trim()
  check(
    /^[\p{L}\p{N}._-]{2,32}$/u.test(display),
    400,
    '账号需 2 至 32 个字母、数字、点、下划线或短横线。',
  )
  check(
    typeof password === 'string' &&
      password.length <= 256 &&
      password.trim() &&
      password.isWellFormed() &&
      [...password].length >= 10 &&
      [...password].length <= 128,
    400,
    '密码长度为 10 至 128 个字符。',
  )
  return { display, key: display.toLowerCase() }
}

export function openSessions(store, clock, invite, ensureOpen) {
  let deriving = 0
  // Persist only digests of rate-limit keys. Count failed, successful and
  // in-flight attempts, including unregistered names, before allocating scrypt.
  function throttle(account) {
    const now = clock()
    const hash = digest(account)
    store.write(() => {
      const { total, own } = store.attempts(hash, now)
      check(total < 48 && own < 8 && deriving < 2, 429, '账号请求过于频繁，请稍后再试。')
      store.remember(hash, now)
    })
  }

  async function authenticate(data) {
    const { display, key } = credentials(data)
    const device = data.device ?? null
    if (device !== null)
      check(
        short(device, 24) && !/[\u202a-\u202e\u2066-\u2069]/u.test(device),
        400,
        '设备备注限 1 至 24 个字符。',
      )
    const registering = data.action === 'register'
    throttle(key)
    if (registering && invite) {
      check(
        typeof data.invite === 'string' &&
          data.invite.length <= 512 &&
          timingSafeEqual(Buffer.from(digest(invite)), Buffer.from(digest(data.invite))),
        403,
        '请输入正确的注册码。',
      )
    }

    const user = registering ? undefined : store.user(key)
    // Unknown names pay the same KDF cost as an incorrect password.
    const salt = user?.salt ?? identifier()
    let result
    deriving++
    try {
      result = await derive(data.password, salt, 32, params)
    } finally {
      deriving--
    }
    ensureOpen()
    if (!registering)
      check(
        user && timingSafeEqual(Buffer.from(user.verifier, 'hex'), result),
        401,
        '账号或密码不正确。',
      )
    return store.write(() => {
      const owner = user?.id ?? identifier()
      if (registering) {
        check(
          store.register(owner, key, display, salt, result.toString('hex')),
          409,
          '此账号已注册，请登录或更换账号。',
        )
      }
      const now = clock()
      const expires = now + lifetime
      const session = randomBytes(32).toString('hex')

      store.issue(owner, digest(session), now, expires, identifier(), device?.trim() || null)
      return { session, username: user?.display ?? display, expires }
    })
  }

  function authorize(session) {
    ensureOpen()
    const message = '会话已失效，请重新登录。'
    check(typeof session === 'string' && /^[0-9a-f]{64}$/.test(session), 401, message)
    const hashed = digest(session)

    const owner = store.owner(hashed, clock())
    check(owner, 401, message)
    return owner
  }
  function connections(session, owner) {
    const hash = digest(session)

    const rows = store.connections(owner, hash, clock())
    return {
      devices: rows.map(({ id, device, expires, current }) => ({
        id,
        device: device || '未命名浏览器',
        created: expires - lifetime,
        expires,
        current: !!current,
      })),
    }
  }

  function manage(data, owner) {
    const hash = digest(data.session)
    if (data.action === 'logout') {
      store.logout(hash)
      return { ok: true }
    }
    if (data.action === 'disconnect') {
      check(typeof data.id === 'string' && /^[0-9a-f]{32}$/.test(data.id))

      check(store.disconnect(owner, hash, data.id, clock()), 404, '未找到该账号的其他有效登录。')
    }
    return connections(data.session, owner)
  }
  return { authenticate, authorize, manage, device: (session) => store.device(digest(session)) }
}
