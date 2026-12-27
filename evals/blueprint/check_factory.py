"""A project-owned behavior check. Run in the disposable Click tree only."""
from pathlib import Path

import click


class CustomCommand(click.Command):
    pass


@click.command(cls=CustomCommand)
def export_data():
    return 42


if Path(click.__file__).resolve() != Path("src/click/__init__.py").resolve():
    raise RuntimeError("Expected the checked-out click package")
if not isinstance(export_data, CustomCommand):
    raise AssertionError("factory discarded the supplied command class")
if export_data.name != "export-data" or export_data.callback() != 42:
    raise AssertionError("factory changed the command name or callback")
print("factory preserved the supplied class, name and callback")
