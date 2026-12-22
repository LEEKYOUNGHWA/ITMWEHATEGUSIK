import test from 'node:test'
import assert from 'node:assert/strict'
import {renderDesign} from '../scripts/design-page.mjs'
import {validSlug} from '../server/workspaces.mjs'
import {devUrl} from '../scripts/dev-db.mjs'

test('design is reserved and all table of contents anchors exist',()=>{
  assert.equal(validSlug('design'),false)
  const html=renderDesign()
  const anchors=Array.from(html.matchAll(/href="#(s[0-9]+)"/g))
  assert.equal(anchors.length,7)
  for(const [,id] of anchors)assert.ok(html.includes('id="'+id+'"'))
  assert.ok(html.includes('/api/workspaces'))
  assert.ok(html.includes('src="/erd.svg"'))
})
test('development endpoint is pinned to an independent project',()=>{
  assert.equal(devUrl,'https://yjbukoljhaxigahsphbv.supabase.co')
})
