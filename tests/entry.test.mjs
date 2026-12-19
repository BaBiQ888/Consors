import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

test('从含符号链接的目录启动时，同步站、节点和客户端命令都实际校验参数', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'consors-cli-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const bin = join(dir, '中文目录')
  symlinkSync(resolve('scripts'), bin, 'dir')
  for (const cmd of ['m31-check', 'm40-check', 'worker60', 'build-mac']) {
    const result = spawnSync(process.execPath, [join(bin, cmd + '.mjs'), '--unknown-option'], {
      cwd: dir,
      env: { PATH: process.env.PATH, HOME: dir },
      encoding: 'utf8',
      timeout: 12000,
    })
    assert.equal(result.error, undefined)
    assert.equal(result.status, 1, cmd + ' 不应静默跳过参数校验')
    assert.match(result.stderr, /[\u4e00-\u9fff]/, cmd + ' 应报告参数错误')
    assert.doesNotMatch(result.stderr, /ERR_MODULE_NOT_FOUND/)
  }
})
