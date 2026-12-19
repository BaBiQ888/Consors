import { verifyDelivery } from '../backend/dist/generated/delivery-verification.js'

try {
  const { summary, files } = await verifyDelivery((message) => console.log('✓ ' + message))
  console.log(
    '\n项目验收通过。' +
      summary.approved +
      ' 项批准，' +
      files +
      ' 个包内文件。仅使用临时公司和本地规则，未调用外部模型或对外发送文件。',
  )
} catch (error) {
  console.error('项目验收未通过。', error.message)
  process.exitCode = 1
}
