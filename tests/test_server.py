import tempfile
import unittest
from pathlib import Path

import server


class ProjectFilesTests(unittest.TestCase):
    def test_write_and_read_stay_inside_project(self):
        with tempfile.TemporaryDirectory() as directory:
            project = Path(directory)
            result = server.call_tool(
                "write_file",
                {"path": "src/main.py", "content": "print('hola')"},
                project,
            )
            self.assertEqual(result, "Archivo guardado: src/main.py")
            self.assertEqual(
                server.call_tool("read_file", {"path": "src/main.py"}, project),
                "print('hola')",
            )

    def test_file_tool_rejects_parent_traversal(self):
        with tempfile.TemporaryDirectory() as directory:
            project = Path(directory) / "proyecto"
            project.mkdir()
            with self.assertRaises(ValueError):
                server.call_tool(
                    "write_file",
                    {"path": "../fuera.txt", "content": "no"},
                    project,
                )

    def test_project_name_rejects_path_separators(self):
        with tempfile.TemporaryDirectory() as directory:
            original = server.PROJECTS_DIR
            server.PROJECTS_DIR = Path(directory)
            try:
                with self.assertRaises(ValueError):
                    server.project_directory("../otro")
            finally:
                server.PROJECTS_DIR = original


if __name__ == "__main__":
    unittest.main()
