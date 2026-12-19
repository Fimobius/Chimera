"""Check turn/steer against an isolated Codex app-server and a loopback-only model fixture."""
import http.server
import json
import os
from pathlib import Path
import queue
import shutil
import subprocess
import tempfile
import threading
import time
import uuid

started = threading.Event()
release = threading.Event()
marker = 'new-' + uuid.uuid4().hex
wrong = 'wrong-' + uuid.uuid4().hex
requests = []
events = queue.Queue()


class Fixture(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        data = self.rfile.read(int(self.headers['content-length']))
        requests.append((marker.encode() in data, wrong.encode() in data))
        n = len(requests)
        if n == 1:
            started.set()
            release.wait(15)
        item = dict(type='message', id=f'msg_{n}', role='assistant', status='completed',
                    content=[dict(type='output_text', text='reply', annotations=[])])
        rid = f'resp_{n}'
        stream = [
            dict(type="response.created", response=dict(id=rid, status="in_progress")),
            dict(type="response.output_item.done", output_index=0, item=item),
            dict(type="response.completed", response=dict(id=rid, status="completed",
                 output=[item], usage=dict(input_tokens=5, output_tokens=2, total_tokens=7)))
        ]
        body = ''.join('event: '+e['type']+'\ndata: '+json.dumps(e)+'\n\n' for e in stream).encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def check(root, server):
    env = {k: os.environ[k] for k in ['PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'TEMP', 'TMP'] if k in os.environ}
    home = root / 'config'
    home.mkdir()
    temp = root / 'temp'
    temp.mkdir()
    env.update(TEMP=str(temp), TMP=str(temp), HOME=str(root), USERPROFILE=str(root), APPDATA=str(root), LOCALAPPDATA=str(root),
               CODEX_HOME=str(home), NO_PROXY="127.0.0.1,localhost",
               HTTPS_PROXY="http://127.0.0.1:1", HTTP_PROXY="http://127.0.0.1:1")
    port = server.server_port
    command = [shutil.which('codex.exe'), 'app-server', '--stdio', '-c', 'model_provider="fixture"',
               '-c', 'model_providers.fixture={name="Fixture",base_url="http://127.0.0.1:'+str(port)+'/v1",wire_api="responses",request_max_retries=0,stream_max_retries=0}',
               '-c', 'model="gpt-5"']
    proc = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                            cwd=root, env=env, text=True, encoding='utf-8')
    def read():
        for line in proc.stdout:
            events.put(json.loads(line))
        events.put({'EOF': True})
    threading.Thread(target=read, daemon=True).start()

    def wait_for(test):
        end = time.monotonic() + 12
        while time.monotonic() < end:
            msg = events.get(timeout=max(0.01, end - time.monotonic()))
            if msg.get('EOF'):
                raise RuntimeError('app-server stopped')
            if test(msg):
                return msg
        raise TimeoutError()

    def rpc(n, method, params, expect_error=False):
        print(json.dumps(dict(method=method, id=n, params=params)), file=proc.stdin, flush=True)
        msg = wait_for(lambda m: m.get('id') == n and 'method' not in m)
        if ('error' in msg) != expect_error:
            raise RuntimeError((method, msg.get('error', 'unexpected acceptance')))
        print(method, 'rejected' if expect_error else 'accepted', msg.get('error', {}).get('message', '')[:130])
        return msg.get('result')

    def text_input(t):
        return [dict(type='text', text=t, text_elements=[])]

    try:
        rpc(1, 'initialize', dict(clientInfo=dict(name='chimera_probe', title='Chimera probe', version='0.1')))
        print('{"method":"initialized"}', file=proc.stdin, flush=True)
        thread = rpc(2, 'thread/start', dict(cwd=str(root), sandbox='read-only', ephemeral=True,
                                            approvalPolicy='never'))['thread']['id']
        turn = rpc(3, 'turn/start', dict(threadId=thread, input=text_input('fixture start')))['turn']['id']
        if not started.wait(8):
            raise TimeoutError('No fixture request')
        rpc(4, 'turn/steer', dict(threadId=thread, expectedTurnId=str(uuid.uuid4()), input=text_input(wrong)), True)
        ok = rpc(5, 'turn/steer', dict(threadId=thread, expectedTurnId=turn, input=text_input(marker)))
        if ok['turnId'] != turn:
            raise RuntimeError('Turn changed')
        release.set()
        done = wait_for(lambda m: m.get('method') == 'turn/completed' and m['params']['turn']['id'] == turn)
        print('status', done['params']['turn']['status'], 'request markers (valid, invalid)', requests)
        rpc(6, 'turn/steer', dict(threadId=thread, expectedTurnId=turn, input=text_input(wrong)), True)
        if not any(a for a, b in requests) or any(b for a, b in requests) or done['params']['turn']['status'] != 'completed':
            raise RuntimeError('Delivery check failed')
    finally:
        release.set()
        proc.stdin.close()
        try:
            proc.wait(4)
        except subprocess.TimeoutExpired:
            proc.terminate()
            proc.wait(5)


if __name__ == '__main__':
    base = Path(__file__).resolve().parents[2] / '.local' / 'testing'
    base.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(prefix='chimera-steer-', dir=base) as tmp:
        with http.server.ThreadingHTTPServer(('127.0.0.1', 0), Fixture) as web:
            threading.Thread(target=web.serve_forever, daemon=True).start()
            try:
                check(Path(tmp), web)
            finally:
                web.shutdown()
