// import crypto from 'https://esm.sh/crypto-browserify@3.12.0'
// import { Buffer } from 'https://esm.sh/buffer@6.0.3'

import crypto from 'crypto-browserify'
import { Buffer } from 'buffer/index.js'

// import crypto from 'node:crypto'
// import {Buffer} from 'node:buffer'

const iv = Buffer.from('0102030405060708')
const presetKey = Buffer.from('0CoJUm6Qyw8W8jud')
const linuxapiKey = Buffer.from('rFgB&h#%2?^eDg:Q')
const base62 = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
const rsaModulus = BigInt('0x' +
  'e0b509f6259df8642dbc35662901477df22677ec152b5ff68ace615bb7b725152b3ab1' +
  '7a876aea8a5aa76d2e417629ec4ee341f56135fccf695280104e0312ecbda92557c9' +
  '3870114af6c9d05c4f7f0c3685b7a46bee255932575cce10b424d813cfe4875d3e' +
  '82047b97ddef52741d546b8e289dc6935b3ece0462db0a22b8e7')

const eapiKey = 'e82ckenh8dichen8'

const aesEncrypt = (buffer, mode, key, iv) => {
  const cipher = crypto.createCipheriv('aes-128-' + mode, key, iv)
  return Buffer.concat([cipher.update(buffer), cipher.final()])
}

const rsaEncrypt = (buffer) => {
  // 固定公钥的无填充 RSA，避免旧版 Deno 的 PEM 解析和 RSA_NO_PADDING 兼容问题。
  let base = BigInt('0x' + buffer.toString('hex'))
  let exponent = 65537n
  let result = 1n
  while (exponent > 0n) {
    if (exponent & 1n) result = result * base % rsaModulus
    base = base * base % rsaModulus
    exponent >>= 1n
  }
  return Buffer.from(result.toString(16).padStart(256, '0'), 'hex')
}

const weapi = (object) => {
  const text = JSON.stringify(object)
  const secretKey = crypto
    .randomBytes(16)
    .map((n) => base62.charAt(n % 62).charCodeAt())
  return {
    params: aesEncrypt(
      Buffer.from(
        aesEncrypt(Buffer.from(text), 'cbc', presetKey, iv).toString('base64'),
      ),
      'cbc',
      secretKey,
      iv,
    ).toString('base64'),
    encSecKey: rsaEncrypt(secretKey.reverse()).toString('hex'),
  }
}

const linuxapi = (object) => {
  const text = JSON.stringify(object)
  return {
    eparams: aesEncrypt(Buffer.from(text), 'ecb', linuxapiKey, '')
      .toString('hex')
      .toUpperCase(),
  }
}

const eapi = (url, object) => {
  const text = typeof object === 'object' ? JSON.stringify(object) : object
  const message = `nobody${url}use${text}md5forencrypt`
  const digest = crypto.createHash('md5').update(message).digest('hex')
  const data = `${url}-36cd479b6b5-${text}-36cd479b6b5-${digest}`
  return {
    params: aesEncrypt(Buffer.from(data), 'ecb', eapiKey, '')
      .toString('hex')
      .toUpperCase(),
  }
}

const decrypt = (cipherBuffer) => {
  const decipher = crypto.createDecipheriv('aes-128-ecb', eapiKey, '')
  return Buffer.concat([decipher.update(cipherBuffer), decipher.final()])
}

export default { weapi, linuxapi, eapi, decrypt }
