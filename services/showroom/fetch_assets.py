import json,os,sys,urllib.request
def get(u): return urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'decoratus-studio'}),timeout=60).read()
def model(name,res='1k'):
    f=json.loads(get(f'https://api.polyhaven.com/files/{name}'))
    g=f['gltf'][res]['gltf']; d=f'/tmp/ph/models/{name}'; os.makedirs(d,exist_ok=True)
    open(f'{d}/{name}.gltf','wb').write(get(g['url']))
    for path,info in g.get('include',{}).items():
        p=f'{d}/{path}'; os.makedirs(os.path.dirname(p),exist_ok=True); open(p,'wb').write(get(info['url']))
    return d
def hdri(name,res='2k'):
    f=json.loads(get(f'https://api.polyhaven.com/files/{name}')); u=f['hdri'][res]['hdr']['url']
    os.makedirs('/tmp/ph/hdri',exist_ok=True); p=f'/tmp/ph/hdri/{name}_{res}.hdr'; open(p,'wb').write(get(u)); return p
def tex(name,res='2k'):
    f=json.loads(get(f'https://api.polyhaven.com/files/{name}')); d=f'/tmp/ph/tex/{name}'; os.makedirs(d,exist_ok=True)
    for m in ('Diffuse','Rough','nor_gl'):
        e=f[m][res]; e=e.get('jpg') or e.get('png'); open(f'{d}/{m}.jpg','wb').write(get(e['url']))
    return d
if __name__=='__main__':
    for kind,names in (('m',sys.argv[2].split(',')),) if sys.argv[1]=='m' else ((sys.argv[1],sys.argv[2].split(',')),):
        for n in names:
            try: print(kind,n,{'m':model,'hdri':hdri,'tex':tex}[kind](n))
            except Exception as e: print('FAIL',n,str(e)[:100])
