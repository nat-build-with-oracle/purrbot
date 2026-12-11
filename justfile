# the next version by the /calver stable scheme (v{yy}.{m}.{d}, Bangkok): `just calver` shows it,
# `just calver --apply` writes package.json + plugin.json and stops (no commit, no tag)
calver *args:
    bin/purrbot-calver {{args}}
