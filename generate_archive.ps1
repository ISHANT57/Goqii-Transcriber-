$sourceDir = "d:\gooqi-medical-transcriber"
$archivePath = "d:\gooqi-medical-transcriber\project_archive.zip"

Write-Host "Starting archival of $sourceDir..."

if (Test-Path $archivePath) {
    Remove-Item $archivePath -Force
}

$excludeDirs = @(
    "node_modules", ".venv", "venv", "__pycache__", ".next", "dist", "build", 
    "coverage", ".cache", ".git", ".gradle", ".turbo", ".claude", "claudeguide"
)

$excludeFiles = @(
    ".DS_Store", "*.log", "*.tmp", "*.exe", "*.dll", "*.apk", "*.aab", 
    "*.har", "*.idsig", "*.class", "*.o", "*.so", "*.pyc"
)

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open($archivePath, 'Create')

$files = Get-ChildItem -Path $sourceDir -Recurse -File

$count = 0
foreach ($file in $files) {
    # Calculate relative path for zip internal structure
    $relativePath = $file.FullName.Substring($sourceDir.Length + 1)
    
    $shouldExclude = $false
    
    # Check against excluded directories
    foreach ($dir in $excludeDirs) {
        # Match if the relative path starts with the excluded dir or contains it
        if ($relativePath -match "^$dir\\" -or $relativePath -match "\\$dir\\") {
            $shouldExclude = $true
            break
        }
    }
    
    if ($shouldExclude) { continue }
    
    # Check against excluded files
    foreach ($pattern in $excludeFiles) {
        if ($file.Name -like $pattern) {
            $shouldExclude = $true
            break
        }
    }
    
    if ($shouldExclude) { continue }
    
    # Add to archive
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file.FullName, $relativePath) | Out-Null
    $count++
}

$zip.Dispose()

Write-Host "Successfully archived $count files to $archivePath"
