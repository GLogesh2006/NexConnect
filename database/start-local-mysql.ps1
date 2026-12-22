$mysqlBin = 'C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqld.exe'
$baseDir  = 'C:\Program Files\MySQL\MySQL Server 8.0'
$dataDir  = 'C:\Users\rithika\AppData\Local\RemoteConnect-MySQL\data'

& $mysqlBin `
  "--basedir=$baseDir" `
  "--datadir=$dataDir" `
  --port=3307 `
  --bind-address=127.0.0.1 `
  --mysqlx=OFF `
  --console
