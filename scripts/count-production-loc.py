"""List tracked production sources for cloc; use the same selection at every revision."""
import pathlib
import subprocess
import sys

command = ['git', 'ls-tree', '-r', '--name-only', sys.argv[1]] if len(sys.argv) > 1 else ['git', 'ls-files']
paths = subprocess.check_output(command, text=True).splitlines()
for path in paths:
    p = pathlib.PurePosixPath(path)
    source = p.parts[0] in {'app', 'server', 'shared'} and p.suffix in {'.ts', '.js', '.mjs', '.vue', '.css'}
    operations = path in {'scripts/migrate-production.mjs', 'scripts/migrate-studio-images.mjs'}
    config = path in {'nuxt.config.ts', 'tailwind.config.ts', 'drizzle.config.ts', 'deploy.sh'}
    if (source or operations or config) and not any(x in path for x in ('.test.', '.spec.', '/migrations/')):
        print(path)
