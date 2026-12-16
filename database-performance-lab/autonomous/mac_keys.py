"""Murex FDE credentials. Only the two provider-specific generic passwords are queried."""
import ctypes as c
from contextlib import ExitStack
import os
import sys

SERVICE = 'com.thekhozachain.murex-fde.sql-engineer'
ACCOUNTS = {'openai': 'OPENAI_API_KEY', 'anthropic': 'ANTHROPIC_API_KEY'}
SESSION = {}
NOT_FOUND = -25300


def active_key(provider):
    """Keep interactive credentials out of child process environments."""
    return SESSION.get(provider) or os.getenv(ACCOUNTS[provider], '').strip()


class KeychainError(Exception):
    pass


def enabled():
    return sys.platform == 'darwin' and os.getenv('MUREX_KEYCHAIN', '1') != '0'


def _item(account, action, secret=None, *, service=SERVICE):
    """Call Security.framework directly, with no shell commands or temporary files."""
    ptr = c.c_void_p
    try:
        cf = c.CDLL('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation')
        sec = c.CDLL('/System/Library/Frameworks/Security.framework/Security')
    except OSError:
        raise KeychainError('macOS Keychain unavailable') from None

    def bind(lib, name, result, *args):
        fn = getattr(lib, name)
        fn.argtypes, fn.restype = args, result
        return fn

    release = bind(cf, 'CFRelease', None, ptr)
    string = bind(cf, 'CFStringCreateWithCString', ptr, ptr, c.c_char_p, c.c_uint32)
    data = bind(cf, 'CFDataCreate', ptr, ptr, c.c_char_p, c.c_long)
    length = bind(cf, 'CFDataGetLength', c.c_long, ptr)
    buffer = bind(cf, 'CFDataGetBytePtr', ptr, ptr)
    dictionary = bind(cf, 'CFDictionaryCreateMutable', ptr, ptr, c.c_long, ptr, ptr)
    put = bind(cf, 'CFDictionarySetValue', None, ptr, ptr, ptr)
    find = bind(sec, 'SecItemCopyMatching', c.c_int32, ptr, c.POINTER(ptr))
    add = bind(sec, 'SecItemAdd', c.c_int32, ptr, ptr)
    update = bind(sec, 'SecItemUpdate', c.c_int32, ptr, ptr)
    remove = bind(sec, 'SecItemDelete', c.c_int32, ptr)

    def const(name):
        return ptr.in_dll(sec, name).value

    def check(status):
        if status:
            raise KeychainError(f'Keychain OSStatus {status}')

    # Null dictionary callbacks borrow keys and values. Keep all local CF objects
    # alive until the Security call finishes, including on errors and cancellation.
    with ExitStack() as stack:
        def own(obj):
            if not obj:
                raise KeychainError('Keychain object unavailable')
            stack.callback(release, obj)
            return obj

        query = own(dictionary(None, 0, None, None))
        put(query, const('kSecClass'), const('kSecClassGenericPassword'))
        for name, value in [('kSecAttrService', service), ('kSecAttrAccount', account)]:
            put(query, const(name), own(string(None, value.encode(), 0x08000100)))
        if action == 'read':
            put(query, const('kSecReturnData'), ptr.in_dll(cf, 'kCFBooleanTrue').value)
            put(query, const('kSecMatchLimit'), const('kSecMatchLimitOne'))
            result = ptr()
            status = find(query, c.byref(result))
            if status == NOT_FOUND:
                return None
            check(status)
            raw = own(result.value)
            try:
                return c.string_at(buffer(raw), length(raw)).decode('ascii')
            except UnicodeError:
                raise KeychainError('Stored credential is unreadable') from None
        if action == 'delete':
            status = remove(query)
            if status != NOT_FOUND:
                check(status)
            return
        if action != 'save' or not secret:
            raise KeychainError('Missing credential or invalid operation')
        value = secret.encode('ascii')
        changes = own(dictionary(None, 0, None, None))
        blob = own(data(None, value, len(value)))
        put(changes, const('kSecValueData'), blob)
        status = update(query, changes)
        if status == NOT_FOUND:
            put(query, const('kSecValueData'), blob)
            status = add(query, None)
        check(status)


def keychain(provider, action, secret=None):
    if not enabled():
        raise KeychainError('macOS Keychain disabled or unavailable')
    return _item(ACCOUNTS[provider], action, secret)
