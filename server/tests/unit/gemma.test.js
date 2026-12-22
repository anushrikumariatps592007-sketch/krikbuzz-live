import test from 'node:test'
import assert from 'node:assert/strict'
import {generate} from '../../src/services/ai.js'
import {grounded} from '../../src/services/commentary.js'

test('Gemma probe only changes commentary transport and preserves exact grounding',async()=>{
  const ball={seq:1,bowler:'Ali',striker:'Rao',outcome:'a single'}
  const line={seq:1,text:'Ali to Rao, a single.'}
  for(const lane of ['commentary','ask','chat']){
    const transport=async(url,options)=>{
      const body=JSON.parse(options.body)
      const probe=lane==='commentary'
      assert.equal(Boolean(body.systemInstruction),!probe)
      assert.equal(Boolean(body.generationConfig.responseSchema),!probe)
      const text=JSON.stringify([line])
      return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text}]}}]})
    }
    const [result]=await generate('test',[ball],{type:'ARRAY'},{AI_MODEL:'gemma-4-31b-it',GEMINI_API_KEY:'test'},transport,lane)
    assert.ok(grounded(ball,result.text))
    assert.ok(!grounded(ball,'Ali to Rao, six runs.'))
  }
})
