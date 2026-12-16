"""Check model visibility before any database work or generation request."""
import getpass
import json
import os
import ssl
import sys
import urllib.error
import urllib.parse
import urllib.request
import warnings

from proposals import NoRedirect
from mac_keys import ACCOUNTS, SESSION, enabled, keychain, KeychainError

HOSTS = {'openai': 'api.openai.com', 'anthropic': 'api.anthropic.com'}
NAMES = {'openai': 'OpenAI', 'anthropic': 'Claude'}


def lookup(provider, model, key):
    """Return a safe status. Never print the request, response body or exception."""
    if not key.isascii() or any(ord(c) < 33 or ord(c) > 126 for c in key):
        return 'invalid', 'Key contains spaces or invalid characters. Paste the key alone.'
    if (provider == 'openai' and key.startswith('sk-ant-')) or (
            provider == 'anthropic' and key.startswith('sk-proj-')):
        return 'invalid', 'This key appears to belong to the other provider.'
    url = 'https://' + HOSTS[provider] + '/v1/models/' + urllib.parse.quote(model, safe='')
    headers = ({'Authorization': 'Bearer ' + key} if provider == 'openai' else
               {'x-api-key': key, 'anthropic-version': '2023-06-01'})
    client = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    try:
        request = urllib.request.Request(url, headers=headers, method='GET')
        with client.open(request, timeout=10) as response:
            data = json.loads(response.read(1000000))
        if not isinstance(data, dict) or not isinstance(data.get('id'), str) or not data['id']:
            return 'error', 'Unexpected model response. Access unverified.'
        return 'ok', 'Key accepted and model visible.'
    except urllib.error.HTTPError as error:
        code = error.code
        if error.fp is not None:
            error.close()
        if code == 401:
            return 'invalid', 'HTTP 401. Authentication rejected. Check or replace the key.'
        if code == 403:
            return 'error', 'HTTP 403. Check project and model-read permissions.'
        if code == 404:
            return 'error', 'HTTP 404. Model unavailable or inaccessible to this account.'
        if code == 429:
            return 'error', 'HTTP 429. Check rate limits and quota, then retry.'
        return 'error', f'HTTP {code}. Provider lookup failed. Key status unknown.'
    except (TimeoutError, urllib.error.URLError, OSError, ssl.SSLError):
        return 'error', 'Connection, TLS or timeout failure. Key status unknown.'
    except (ValueError, TypeError):
        return 'error', 'Invalid model response. Key status unknown.'


def hidden(prompt):
    # Refuse getpass fallback to echoed input on unsupported terminals.
    try:
        with warnings.catch_warnings():
            warnings.simplefilter('error', getpass.GetPassWarning)
            return getpass.getpass(prompt).strip()
    except (getpass.GetPassWarning, EOFError, OSError):
        return ''


def check_access(selected, *, replace=False):
    """Check credentials before using them. Persist only verified interactive input."""
    if not selected:
        return True
    print('Checking API access before database setup. No generation requests.', flush=True)
    valid = True
    for provider, models in selected.items():
        label = NAMES[provider]
        env = ACCOUNTS[provider]
        SESSION.pop(provider, None)
        key = '' if replace else os.getenv(env, '').strip()
        interactive = sys.stdin.isatty()
        persist = enabled()
        if key:
            print(f'{label} · Using {env} from the environment.', flush=True)
        elif persist and not replace:
            try:
                key = keychain(provider, 'read')
                if key:
                    print(f'{label} · Using macOS Keychain.', flush=True)
            except KeychainError as error:
                print(f'FAIL · {label} · {error}. Unlock Keychain or use MUREX_KEYCHAIN=0.')
                valid = False
                continue
        entered = False
        if not key and interactive:
            note = 'save after validation' if persist else 'session only'
            key = hidden(f'{env} (hidden, {note}): ')
            entered = True
        if not key:
            print(f'FAIL · {label} · Missing {env}.', flush=True)
            valid = False
            continue
        for attempt in range(2):
            for model in dict.fromkeys(models):
                print(f'Checking {label} · {model} …', flush=True)
                status, detail = lookup(provider, model, key)
                print(f'{"PASS" if status == "ok" else "FAIL"} · {label} · {detail}', flush=True)
                if status != 'ok':
                    break
            else:
                if entered and persist:
                    try:
                        keychain(provider, 'save', key)
                        if keychain(provider, 'read') != key:
                            raise KeychainError('Keychain read-back did not match')
                        print(f'{label} · Saved and verified in macOS Keychain.', flush=True)
                        if os.getenv(env):
                            print(f'Unset {env} in your shell to use the saved key on future runs.')
                    except KeychainError as error:
                        print(f'FAIL · {label} · {error}. Keychain save could not be confirmed.')
                        valid = False
                        break
                SESSION[provider] = key
                break
            if status == 'invalid' and interactive and attempt == 0:
                entered = True
                key = hidden(f'Re-enter {env} (hidden, Enter cancels): ')
                if key:
                    continue
            valid = False
            break
    if not valid:
        print('Preflight stopped. No database created and no generation requests sent.', flush=True)
    else:
        print('Preflight passed. Billing and generation permissions are checked by the provider at generation time.', flush=True)
    return valid


def check_single(args):
    if args.provider in HOSTS and not check_access({args.provider: [args.model]}):
        raise SystemExit(2)
