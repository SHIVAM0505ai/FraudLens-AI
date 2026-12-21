from pathlib import Path
import kagglehub
import shutil

PROJECT_ROOT = Path(__file__).resolve().parent.parent
RAW_DATA_DIR = PROJECT_ROOT / "ml" / "data" / "raw"

RAW_DATA_DIR.mkdir(parents=True, exist_ok=True)

print("Downloading PaySim dataset...")

dataset_path = kagglehub.dataset_download(
    "ealaxi/paysim1"
)

source_dir = Path(dataset_path)

print(f"Dataset downloaded to: {source_dir}")

copied_files = 0

for file_path in source_dir.rglob("*"):
    if file_path.is_file():
        destination = RAW_DATA_DIR / file_path.name

        if not destination.exists():
            shutil.copy2(file_path, destination)
            copied_files += 1

print(f"\nDownload completed.")
print(f"Files copied: {copied_files}")
print(f"Dataset location: {RAW_DATA_DIR}")

for file_path in RAW_DATA_DIR.iterdir():
    if file_path.is_file():
        print(f"{file_path.name} - {file_path.stat().st_size / (1024 * 1024):.2f} MB")