import crypto from 'node:crypto'
import browserCrypto from 'crypto-browserify'
import encrypt from '../src/providers/netease/crypto.js'
import { afterEach, expect, test, vi } from 'vitest'

const publicKey = `-----BEGIN PUBLIC KEY-----
MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDgtQn2JZ34ZC28NWYpAUd98iZ3
7BUrX/aKzmFbt7clFSs6sXqHauqKWqdtLkF2KexO40H1YTX8z2lSgBBOAxLsvakl
V8k4cBFK9snQXE9/DDaFt6Rr7iVZMldczhC0JNgTz+SHXT6CBHuX3e9SdB1Ua44o
ncaTWz7OBGLbCiK45wIDAQAB
-----END PUBLIC KEY-----`
const base62 = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'

afterEach(() => vi.restoreAllMocks())

test.each([
    '00000000000000000000000000000000',
    'ffffffffffffffffffffffffffffffff',
    '000102030405060708090a0b0c0d0e0f',
    '090d3859ff6840b2280f4708cf08cdae', // RSA 密文以 0000 开头，必须保留定长补齐。
])('weapi matches native RSA and preserves the request body (%s)', hex => {
    const randomBytes = vi.spyOn(browserCrypto, 'randomBytes')
    const object = { c: '[{"id":473403185}]' }
    const bytes = Buffer.from(hex, 'hex')
    randomBytes.mockReturnValueOnce(bytes)
    const secretKey = bytes.map(n => base62.charCodeAt(n % 62))
    const reversedKey = Buffer.from(secretKey).reverse()
    const expected = crypto.publicEncrypt(
        { key: publicKey, padding: crypto.constants.RSA_NO_PADDING },
        Buffer.concat([Buffer.alloc(112), reversedKey]),
    ).toString('hex')

    const result = encrypt.weapi(object)
    expect(result.encSecKey).toBe(expected)
    expect(result.encSecKey).toHaveLength(256)

    const decrypt = (data, key) => {
        const decipher = crypto.createDecipheriv('aes-128-cbc', key, '0102030405060708')
        return Buffer.concat([decipher.update(data, 'base64'), decipher.final()]).toString()
    }
    expect(JSON.parse(decrypt(decrypt(result.params, secretKey), '0CoJUm6Qyw8W8jud'))).toEqual(object)
})
