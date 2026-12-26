// Presentation only. These rules do not change the spoken words, messages,
// decisions or the order of speakers. Keep regular statements neutral.
export function delivery(text: string) {
  if (
    /[?？]|(?:吗|呢|么|如何|怎么看|能否|是否)[。！…\s]*$|为什么|怎么做|能不能|可不可以/.test(text)
  )
    return { mood: '询问', speed: 0.967 }
  if (/抱歉|对不起|没关系|不用担心|别担心|别着急|慢慢来|不着急|辛苦了/.test(text))
    return { mood: '安抚', speed: 0.912 }
  if (
    /风险|警告|紧急|失败|故障|隐患|注意|问题|延期|不太好|不行|小心/.test(
      text.replace(/(?:没有|没|无|排除|不存在|解决了)(?:任何)?(?:问题|风险|隐患|故障)/g, ''),
    )
  )
    return { mood: '提醒', speed: 0.94 }
  if (/太好|好消息|恭喜|太棒|欢迎|谢谢|感谢|成功|真棒|做得好|加油|早上好/.test(text))
    return { mood: '欣喜', speed: 1.055 }
  if (/[！!]|重点|必须|务必|关键|请记住|一定要/.test(text)) return { mood: '强调', speed: 0.96 }
  return { mood: '陈述', speed: 1 }
}
