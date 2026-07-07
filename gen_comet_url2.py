import json, base64
config = {
    "debridServices": [{"service": "realdebrid", "apiKey": "CSKABT77VY7LI3BDFACQWF7G7JJ6RNSXRAMX3XDQ3QQLNZTVJLVA"}],
    "enableTorrent": False,
    "cachedOnly": True,
    "removeTrash": True,
    "maxResultsPerResolution": 5
}
b64 = base64.urlsafe_b64encode(json.dumps(config).encode()).decode().rstrip("=")
print(f"Config: {json.dumps(config, indent=2)}")
print(f"URL: http://localhost:3336/{b64}/manifest.json")
