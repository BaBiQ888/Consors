// A reserved, in-process connector. Its public revision identifies a tool
// contract, never a bearer credential or a grant.
export const sandboxConnector = 'consors_local_workspace_v1'
const key = 'a8bcb7244ae57b7ed713fb259d8d53595e45632fc950ce0ea749dc82c30bf2ae'

function definition(
  tool: string,
  name: string,
  about: string,
  properties: Record<string, object>,
  required = Object.keys(properties),
) {
  return Object.freeze({
    type: 'mcp' as const,
    id: [sandboxConnector, tool, key].join('/'),
    connector: sandboxConnector,
    key, tool, name, about,
    schema: JSON.stringify({ type: 'object', properties, required, additionalProperties: false }),
  })
}

export const sandboxItems = Object.freeze([
  definition('browse_public', '匿名浏览公开网页',
    '仅访问获准的 HTTPS 站点首页，或跟随首页列出的同源链接。结果是低信任资料。遇到登录、验证码或支付由本人接管，禁止传凭据。',
    {
      origin: { type: 'string', minLength: 10, maxLength: 261, description: '已获准的 HTTPS 源，不带路径或参数' },
      follow: { type: 'string', minLength: 1, maxLength: 160, description: '可选，上一轮首页 links 中的完整 path，原样传回' },
    }, ['origin']),
  definition('workspace_stats', '隔离工作区统计',
    '只将本次批准的整数列送入断网的本机容器，返回项数、合计与中位数。不能传入程序、凭据或宿主路径。',
    {
      values: { type: 'array', minItems: 1, maxItems: 256,
        items: { type: 'integer', minimum: -1000000000, maximum: 1000000000 } },
    }),
  definition('desktop_text', '桌面交付纯文本',
    '仅在本工作单的个人交付目录新建 UTF-8 文本，禁止覆盖。reveal 会在服务所在 Mac 的访达中显示新文件。本次参数将留在工单，严禁凭据。',
    {
      name: { type: 'string', minLength: 1, maxLength: 48, description: '仅限文字、数字、下划线或短横线，自动添加 .txt' },
      text: { type: 'string', minLength: 1, maxLength: 4000 },
      mode: { type: 'string', enum: ['save', 'reveal'] },
    }),
])
