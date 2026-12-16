"""Manage only Murex FDE's two macOS Keychain entries."""
import argparse
import sys
from mac_keys import ACCOUNTS, KeychainError, enabled, keychain
from preflight import check_access
from tournament import PROFILES


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['replace', 'forget'])
    parser.add_argument('provider', choices=list(ACCOUNTS))
    args = parser.parse_args()
    if not enabled():
        parser.error('Requires macOS with MUREX_KEYCHAIN enabled')
    if args.action == 'forget':
        try:
            keychain(args.provider, 'delete')
        except KeychainError as error:
            print(error)
            return 2
        print('Local Keychain entry removed if present. Provider API key remains active.')
        return 0
    model = PROFILES['mini' if args.provider=='openai' else 'sonnet'][1]
    return 0 if check_access({args.provider:[model]},replace=True) else 2


if __name__=='__main__':
    sys.exit(main())
