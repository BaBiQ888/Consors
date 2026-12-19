import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { check, short, MiB, type Clock, type SessionRepository } from '../domain/cloud.ts'
const lifetime = 12 * 60 * 60 * 1000
const identifier = () => randomBytes(16).toString('hex')
const digest = (s: string) =>
  createHash('sha256')
    .update(s)
    .digest('hex')
function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 32, params, (error, value) => (error ? reject(error) : resolve(value)))
  })
}
const params = { N: 32768, r: 8, p: 3, maxmem: 64 * MiB }
function credentials({ username, password }: Record<string, unknown>) {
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
  return { display, key: display.toLowerCase(), password }
}

export class SessionService {
  private deriving = 0
  private readonly store: SessionRepository
  private readonly clock: Clock
  private readonly invite: string
  private readonly ensureOpen: () => void

  constructor(store: SessionRepository, clock: Clock, invite: string, ensureOpen: () => void) {
    this.store = store
    this.clock = clock
    this.invite = invite
    this.ensureOpen = ensureOpen
  }

  // Persist only digests of rate-limit keys. Count failed, successful and
  // in-flight attempts, including unregistered names, before allocating scrypt.
  private throttle(account: string) {
    const now = this.clock()
    const hash = digest(account)
    this.store.write(() => {
      const { total, own } = this.store.attempts(hash, now)
      check(total < 48 && own < 8 && this.deriving < 2, 429, '账号请求过于频繁，请稍后再试。')
      this.store.remember(hash, now)
    })
  }

  async authenticate(data: Record<string, unknown>) {
    const { display, key, password } = credentials(data)
    const device = data.device ?? null
    if (device !== null)
      check(
        short(device, 24) && !/[\u202a-\u202e\u2066-\u2069]/u.test(device),
        400,
        '设备备注限 1 至 24 个字符。',
      )
    const registering = data.action === 'register'
    this.throttle(key)
    if (registering && this.invite) {
      check(
        typeof data.invite === 'string' &&
          data.invite.length <= 512 &&
          timingSafeEqual(Buffer.from(digest(this.invite)), Buffer.from(digest(data.invite))),
        403,
        '请输入正确的注册码。',
      )
    }

    const user = registering ? undefined : this.store.user(key)
    // Unknown names pay the same KDF cost as an incorrect password.
    const salt = user?.salt ?? identifier()
    let result: Awaited<ReturnType<typeof derive>>
    this.deriving++
    try {
      result = await derive(password, salt)
    } finally {
      this.deriving--
    }
    this.ensureOpen()
    if (!registering)
      check(
        user && timingSafeEqual(Buffer.from(user.verifier, 'hex'), result),
        401,
        '账号或密码不正确。',
      )
    return this.store.write(() => {
      const owner = user?.id ?? identifier()
      if (registering) {
        check(
          this.store.register(owner, key, display, salt, result.toString('hex')),
          409,
          '此账号已注册，请登录或更换账号。',
        )
      }
      const now = this.clock()
      const expires = now + lifetime
      const session = randomBytes(32).toString('hex')

      this.store.issue(owner, digest(session), now, expires, identifier(), device?.trim() || null)
      return { session, username: user?.display ?? display, expires }
    })
  }

  authorize(session: unknown) {
    this.ensureOpen()
    const message = '会话已失效，请重新登录。'
    check(typeof session === 'string' && /^[0-9a-f]{64}$/.test(session), 401, message)
    const hashed = digest(session)

    const owner = this.store.owner(hashed, this.clock())
    check(owner, 401, message)
    return owner
  }
  private connections(session: string, owner: string) {
    const hash = digest(session)

    const rows = this.store.connections(owner, hash, this.clock())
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

  manage(data: Record<string, unknown>, owner: string) {
    check(typeof data.session === 'string')
    const hash = digest(data.session)
    if (data.action === 'logout') {
      this.store.logout(hash)
      return { ok: true }
    }
    if (data.action === 'disconnect') {
      check(typeof data.id === 'string' && /^[0-9a-f]{32}$/.test(data.id))

      check(
        this.store.disconnect(owner, hash, data.id, this.clock()),
        404,
        '未找到该账号的其他有效登录。',
      )
    }
    return this.connections(data.session, owner)
  }
  device(session: string) {
    return this.store.device(digest(session))
  }
}

export function openSessions(
  store: SessionRepository,
  clock: Clock,
  invite: string,
  ensureOpen: () => void,
) {
  const service = new SessionService(store, clock, invite, ensureOpen)
  return {
    authenticate: service.authenticate.bind(service),
    authorize: service.authorize.bind(service),
    manage: service.manage.bind(service),
    device: service.device.bind(service),
  }
}
