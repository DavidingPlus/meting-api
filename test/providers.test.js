import Providers from "../src/providers/index.js"
import examples from "../src/example.js"
import api from '../src/service/api.js'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { test, expect } from 'vitest'

const app = new Hono()
app.use('*', cors())
app.get('/api', api)

// test('examples match providers', () => {
//     const p = new Providers()
//     const provider_list = p.get_provider_list()
//     expect(new Set(provider_list)).toEqual(new Set(Object.keys(examples)))
// })

test('test provider support_type', () => {
    const p = new Providers()
    Object.keys(examples).map(provider_name => {
        const provider = p.get(provider_name)
        Object.keys(examples[provider_name]).map(type => {
            expect(provider.support_type).toContain(type)
        })
    })
})

const YT_API = globalThis?.Deno?.env?.get("YT_API") || globalThis?.process?.env?.YT_API

test('test api', async () => {
    for (const provider_name in examples) {
        if (["ytmusic", "spotify"].includes(provider_name) && !YT_API) {
            console.log("external api not found, skipping...")
            continue
        }
        for (const type in examples[provider_name]) {
            // GitHub runner 可能被 GD 拒绝访问；仅跳过真实音频解析，模拟测试照常运行。
            if (provider_name === 'netease_gd' && type === 'url' && process.env.GITHUB_ACTIONS === 'true') {
                console.log('Skipping GD live audio lookup on GitHub Actions; mocked GD tests still run.')
                continue
            }

            const url = `http://localhost:3000/api?server=${provider_name}&type=${type}&id=${examples[provider_name][type].value}`
            const is_gd = provider_name === 'netease_gd'
            const max_attempts = is_gd ? 3 : 5
            let res, count = 0
            while (count < max_attempts) {
                res = await app.request(url)
                console.log("testing " + url)
                console.log(res.status)
                if (200 <= res.status && res.status < 400) {
                    break
                } else {
                    count++
                    console.error(await res.text())
                    if (count >= max_attempts || (is_gd && ![502, 504].includes(res.status))) break
                    // GD 错误会缓存 15 秒，必须等缓存过期后再重试。
                    const delay = is_gd ? 16000 : 1000
                    console.log(`retrying ${count} after ${delay / 1000}s`)
                    await new Promise(resolve => setTimeout(resolve, delay))
                }
            }

            expect(res).toBeDefined()
            expect(res.status).toBeGreaterThanOrEqual(200)
            expect(res.status).toBeLessThan(400)
            if (is_gd && type === 'url') {
                expect(res.status).toBe(302)
                expect(new URL(res.headers.get('Location')).protocol).toBe('https:')
            }
        }

    }
}, 10 * 60 * 1000)
