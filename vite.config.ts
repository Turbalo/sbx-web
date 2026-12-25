import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
export default defineConfig({
  base: './',
  server: { host:'127.0.0.1', cors:false, strictPort:true },
  build:{
    target:'es2022', sourcemap:false, assetsInlineLimit:0,
    // Cache translations independently. Switching languages stays synchronous.
    rolldownOptions:{output:{codeSplitting:{groups:[{name:'languages',test:/[\\/]src[\\/]locales[\\/]/}]}}},
  },
  plugins:[react(), {
    name:'preview-pages-csp',
    async configurePreviewServer(server) {
      // Test the deployed policy with the compiled app. Vite dev needs HMR.
      const headers=await readFile(join(server.config.build.outDir,'_headers'),'utf8')
      const policy=headers.match(/^\s*Content-Security-Policy: (.+)$/m)?.[1]
      if(!policy)throw new Error('Missing Content-Security-Policy in the build')
      server.middlewares.use((_req,res,next)=>{
        res.setHeader('Content-Security-Policy',policy)
        next()
      })
    }
  }, {
    name:'third-party-notices', apply:'build',
    async generateBundle(){
      const modules=['@fontsource-variable/manrope','@fontsource/ibm-plex-mono','react','react-dom','scheduler','lucide-react']
      const notices=['SBX Web\n\n'+await readFile('LICENSE','utf8'), await readFile('protocol/NOTICE','utf8')]
      for(const mod of modules)notices.push(mod+'\n\n'+await readFile(join('node_modules',mod,'LICENSE'),'utf8'))
      this.emitFile({type:'asset',fileName:'THIRD-PARTY.txt',source:notices.join('\n\n')})
    }
  }, {
    name:'local-g6-preview', apply:'serve',
    configureServer(server) {
      // Optional local import, never included in a production bundle.
      server.middlewares.use('/__local-presets', async(req,res)=>{
        const {host}=req.headers
        const local = host && /^127\.0\.0\.1:\d+$/.test(host) &&
          req.socket.remoteAddress === '127.0.0.1' && req.headers['sec-fetch-site']==='same-origin' &&
          req.headers['x-sbx-preview']==='1' && req.method==='GET'
        if(!local || !process.env.LOCALAPPDATA){res.writeHead(404).end();return}
        try{
          const raw=await readFile(join(process.env.LOCALAPPDATA,'SBX-Web','G6-preview.json'),'utf8')
          if(JSON.parse(raw).preview!==true) throw Error()
          res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(raw)
        }catch{res.writeHead(404).end()}
      })
    }
  }]
})
