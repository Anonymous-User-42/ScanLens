import argparse
import shutil
import subprocess
import sys
import time
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent


def adb(*args):
    return subprocess.run(['adb', *args], capture_output=True, text=True, timeout=15)


def devices(output):
    return {parts[0]: parts[1] for line in output.splitlines()
            if len(parts := line.split()) >= 2 and not line.startswith(('List of', '*'))}


def connect(serial, port):
    mapping = f'tcp:{port}'
    result = adb('-s', serial, 'reverse', mapping, mapping)
    if result.returncode:
        raise RuntimeError(result.stderr.strip() or result.stdout.strip())
    result = adb('-s', serial, 'reverse', '--list')
    if result.returncode or f'{mapping} {mapping}' not in result.stdout:
        raise RuntimeError('Unable to verify reverse port mapping')
    url = f'http://localhost:{port}/?debug=1'
    result = adb('-s', serial, 'shell', 'am', 'start', '-a', 'android.intent.action.VIEW',
                 '-d', url, '-p', 'com.android.chrome')
    if result.returncode or 'Error' in result.stdout or 'Error' in result.stderr:
        print(f'{serial}: Chrome did not open. Open {url} manually.', flush=True)
    else:
        print(f'{serial}: opened {url}', flush=True)


def server_ready(port):
    try:
        with urlopen(f'http://127.0.0.1:{port}/', timeout=1) as response:
            return b'name="scanlens-version" content="3.1.0"' in response.read(100000)
    except OSError:
        return False


def main():
    parser = argparse.ArgumentParser(description='Serve ScanLens and launch it on USB-connected Android phones.')
    parser.add_argument('--port', type=int, default=8002)
    parser.add_argument('--once', action='store_true', help='Configure connected phones and exit (requires running server).')
    args = parser.parse_args()
    if not shutil.which('adb'):
        parser.error('ADB missing. Install Android platform-tools and check adb version.')
    if not (ROOT / 'dist/index.html').exists():
        parser.error('Build first: npm ci && npm run build')
    server = None
    if not server_ready(args.port):
        if args.once:
            parser.error(f'Start python main.py --port {args.port} first, or omit --once.')
        server = subprocess.Popen([sys.executable, str(ROOT / 'main.py'), '--port', str(args.port)], cwd=ROOT)
        for _ in range(30):
            if server_ready(args.port):
                break
            if server.poll() is not None:
                parser.error('Server failed to start. Check the port.')
            time.sleep(.2)
        else:
            server.terminate()
            parser.error('Server did not respond.')
    print(f'ScanLens ready at http://localhost:{args.port}. Connect and authorize phones. Ctrl+C to stop.', flush=True)
    connected, previous = set(), {}
    try:
        while True:
            try:
                result = adb('devices', '-l')
                if result.returncode:
                    raise RuntimeError(result.stderr.strip())
                current = devices(result.stdout)
                for serial, state in current.items():
                    if state != 'device' and previous.get(serial) != state:
                        print(f'{serial}: {state}. Unlock phone and accept USB debugging.', flush=True)
                active = {serial for serial, state in current.items() if state == 'device'}
                for serial in sorted(active):
                    if serial in connected:
                        check = adb('-s', serial, 'reverse', '--list')
                        if check.returncode or f'tcp:{args.port} tcp:{args.port}' not in check.stdout:
                            connected.discard(serial)
                    if serial not in connected:
                        try:
                            connect(serial, args.port)
                            connected.add(serial)
                        except (RuntimeError, subprocess.TimeoutExpired) as e:
                            print(f'{serial}: {e}', flush=True)
                for serial in sorted(connected - active):
                    print(f'{serial}: disconnected', flush=True)
                connected &= active
                previous = current
                if not active and not current and args.once:
                    print('No USB devices. Check cable and adb devices -l.', flush=True)
            except (RuntimeError, subprocess.TimeoutExpired) as e:
                print(f'ADB: {e}', flush=True)
            if args.once:
                break
            if server and server.poll() is not None:
                raise RuntimeError('ScanLens server stopped.')
            time.sleep(2)
    except KeyboardInterrupt:
        pass
    finally:
        if server:
            for serial in connected:
                try:
                    adb('-s', serial, 'reverse', '--remove', f'tcp:{args.port}')
                except subprocess.TimeoutExpired:
                    pass
            if server.poll() is None:
                server.terminate()
                server.wait(timeout=5)


if __name__ == '__main__':
    main()
