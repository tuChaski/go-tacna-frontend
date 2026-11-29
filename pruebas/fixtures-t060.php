<?php

/** Datos exclusivos del stack efímero T060. El checkout backend está montado
 * de solo lectura y la conexión se comprueba antes de crear cualquier fixture. */
require '/var/www/html/vendor/autoload.php';
$app = require '/var/www/html/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
if (config('database.connections.pgsql.database') !== 'gotacna_t060_qa'
    || !str_starts_with((string) config('database.connections.pgsql.host'), 'gotacna-t060-qa-')) {
    throw new RuntimeException('Las fixtures solo pueden ejecutarse en la base aislada de T060.');
}
if (Illuminate\Support\Facades\Artisan::call('migrate', ['--force' => true]) !== 0) {
    throw new RuntimeException('No se completaron las migraciones aisladas de QA.');
}
$pass = 'Solo-QA-T060-aislado';
$empresas = [];
foreach ([1, 2] as $numero) {
    $empresa = App\Models\Empresa::factory()->create(['razon_social' => 'QA T060 empresa '.$numero, 'activo' => true]);
    $admin = App\Models\Usuario::factory()->create(['correo' => 'qa-admin'.$numero.'@example.invalid', 'password_hash' => $pass, 'rol' => 'admin_empresa', 'activo' => true]);
    App\Models\AdministradorEmpresaPerfil::create(['usuario_id' => $admin->id, 'empresa_id' => $empresa->id, 'cargo' => 'QA']);
    $ruta = App\Models\Ruta::create(['empresa_id' => $empresa->id, 'nombre_ruta' => 'QA T060 ruta '.$numero, 'activo' => true]);
    App\Models\Ruta::guardarTrazado($ruta->id, ['type' => 'LineString', 'coordinates' => [[-70.26, -18.02], [-70.25, -18.01], [-70.24, -18.005]]]);
    $unidades = [];
    for ($i = 1; $i <= ($numero === 1 ? 13 : 1); $i++) {
        $conductor = null;
        if ($i === 1 || $i === 13) {
            $usuario = App\Models\Usuario::factory()->create(['correo' => 'qa-driver'.$numero.'-'.$i.'@example.invalid', 'password_hash' => $pass, 'rol' => 'conductor', 'activo' => true]);
            $conductor = App\Models\ConductorPerfil::create(['usuario_id' => $usuario->id, 'empresa_id' => $empresa->id, 'licencia_conducir' => 'QA-'.$numero.'-'.$i, 'estado_operativo' => 'sin_conexion']);
        }
        $micro = App\Models\Micro::factory()->create(['empresa_id' => $empresa->id, 'ruta_id' => $ruta->id, 'conductor_actual_id' => $conductor?->id, 'placa' => sprintf('QA-%d-%03d', $numero, $i), 'estado' => 'disponible']);
        $unidades[] = $micro->id;
    }
    $empresas[] = ['id' => $empresa->id, 'adminId' => $admin->id, 'rutaId' => $ruta->id, 'micros' => $unidades];
}
App\Models\Usuario::factory()->create(['correo' => 'qa-general@example.invalid', 'password_hash' => $pass, 'rol' => 'admin_general', 'activo' => true]);
echo json_encode($empresas, JSON_THROW_ON_ERROR);
