import { get_song_url } from './song.js'

export default {
    register: (ctx) => {
        const netease = ctx.get('netease')
        ctx.register('netease_gd', {
            support_type: netease.support_type,
            handle: (type, id, cookie = '') => type === 'url'
                ? get_song_url(id)
                : netease.handle(type, id, cookie),
        })
    }
}
