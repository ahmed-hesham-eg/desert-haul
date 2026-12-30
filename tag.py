import json, sys, urllib.request, urllib.error
TOKEN = open('/home/sandbox/.vault/github-pages-deploy-token-9b77bf/password').read().strip()
OWNER, REPO = 'ahmed-hesham-eg', 'desert-haul'
def api(method, path, body=None):
    req = urllib.request.Request('https://api.github.com' + path, data=json.dumps(body).encode() if body is not None else None, method=method)
    req.add_header('Authorization', 'token ' + TOKEN); req.add_header('Accept', 'application/vnd.github+json')
    req.add_header('Content-Type', 'application/json')
    try:
        with urllib.request.urlopen(req) as r: return json.loads(r.read().decode() or '{}')
    except urllib.error.HTTPError as e:
        return {'__error': e.code, '__body': e.read().decode()[:200]}
if sys.argv[1] == 'head':
    print(api('GET', '/repos/%s/%s/git/ref/heads/main' % (OWNER, REPO))['object']['sha'])
elif sys.argv[1] == 'tag':
    name, sha = sys.argv[2], sys.argv[3]
    r = api('POST', '/repos/%s/%s/git/refs' % (OWNER, REPO), {'ref': 'refs/tags/' + name, 'sha': sha})
    print('tag', name, '->', r.get('ref') or r)
