"""Interaktywna konfiguracja SMS dla PartyPass."""
import getpass
import json
import re
import subprocess
import sys
from urllib.parse import urlparse


def main():
    if not sys.stdin.isatty():
        sys.exit("Uruchom w terminalu interaktywnym.")
    sid = input("Twilio Account SID: ").strip()
    if not re.fullmatch(r"AC[0-9a-fA-F]{32}", sid):
        sys.exit("Nieprawidłowy Account SID.")
    sender = input("Numer Twilio z prefiksem kraju (+...): ").strip()
    if not re.fullmatch(r"\+[1-9]\d{7,14}", sender):
        sys.exit("Nieprawidłowy numer.")
    origin = input("Publiczny adres aplikacji [https://partypass-app-9539e.web.app]: ").strip().rstrip("/")
    origin = origin or "https://partypass-app-9539e.web.app"
    if not re.fullmatch(r"https://[\w.-]+", origin, re.ASCII) or not urlparse(origin).hostname:
        sys.exit("Podaj domenę HTTPS bez ścieżki.")
    users = ["Ke29ldLuf4hk54v88X7LyUHxZZ43"]
    print("Jedyny UID uprawniony do SMS:", users[0])
    token = getpass.getpass("Twilio Auth Token (ukryty): ").strip()
    if not token:
        sys.exit("Brak tokenu.")
    if input("Zapisać nową wersję SMS_CONFIG w partypass-app-9539e z podaną listą UID? [tak/N] ").strip().lower() != "tak":
        sys.exit("Anulowano.")
    config = {"sid": sid, "from": sender, "origin": origin, "users": users, "token": token}
    subprocess.run(["npx", "--yes", "firebase-tools", "functions:secrets:set", "SMS_CONFIG",
                    "--project", "partypass-app-9539e", "--data-file", "-", "--non-interactive"],
                   input=json.dumps(config), text=True, check=True)


if __name__ == "__main__":
    main()
