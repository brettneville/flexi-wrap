<?php
namespace FlexiWrap;

if (!defined('ABSPATH')) { exit; }

final class Admin {

    public static function init() : void {
        add_action('admin_menu', [__CLASS__, 'add_menu']);
        add_action('admin_init', [__CLASS__, 'register_settings']);
    }

    public static function add_menu() : void {
        add_options_page(
            'FlexiWrap',
            'FlexiWrap',
            'manage_options',
            'flexiwrap',
            [__CLASS__, 'render_page']
        );
    }

    public static function register_settings() : void {
        register_setting('flexiwrap', 'flexiwrap_options', [
            'type' => 'array',
            'sanitize_callback' => [__CLASS__, 'sanitize_options'],
            'default' => [],
        ]);

        add_settings_section('flexiwrap_main', 'FlexiWrap Settings', function() {
            echo '<p>FlexiWrap renders listing pages from the JSON output created by the FlexiWrap scraper.</p>';
        }, 'flexiwrap');

        add_settings_field('json_path', 'JSON file path', [__CLASS__, 'field_json_path'], 'flexiwrap', 'flexiwrap_main');
        add_settings_field('per_page', 'Listings per page', [__CLASS__, 'field_per_page'], 'flexiwrap', 'flexiwrap_main');
        add_settings_field('aliases_json', 'Subdivision aliases (optional)', [__CLASS__, 'field_aliases'], 'flexiwrap', 'flexiwrap_main');
    }

    public static function sanitize_options($input) : array {
        $out = [];
        $out['json_path'] = isset($input['json_path']) ? sanitize_text_field((string)$input['json_path']) : '';
        $out['per_page'] = isset($input['per_page']) ? max(1, (int)$input['per_page']) : 24;

        // Allow raw JSON text for aliases; we'll validate on read.
        $out['aliases_json'] = isset($input['aliases_json']) ? wp_kses_post((string)$input['aliases_json']) : '';

        return $out;
    }

    public static function field_json_path() : void {
        $opts = Data::get_options();
        $v = esc_attr((string)$opts['json_path']);
        echo '<input type="text" class="regular-text" name="flexiwrap_options[json_path]" value="' . $v . '" placeholder="/absolute/path/to/listings_all_with_photos.json" />';
        echo '<p class="description">Best practice: use an absolute path on the server. Relative paths are resolved from the WordPress root.</p>';
    }

    public static function field_per_page() : void {
        $opts = Data::get_options();
        $v = (int)$opts['per_page'];
        echo '<input type="number" min="1" max="200" name="flexiwrap_options[per_page]" value="' . esc_attr((string)$v) . '" />';
    }

    public static function field_aliases() : void {
        $opts = Data::get_options();
        $v = (string)$opts['aliases_json'];
        echo '<textarea name="flexiwrap_options[aliases_json]" rows="8" class="large-text code" placeholder="{"riverlights":["riverlights-marina-village","riverlights-phase-2"]}">' . esc_textarea($v) . '</textarea>';
        echo '<p class="description">JSON map of page slug to additional subdivision keys included on that page.</p>';
    }

    public static function render_page() : void {
        if (!current_user_can('manage_options')) { return; }
        echo '<div class="wrap"><h1>FlexiWrap</h1>';
        echo '<p><strong>Routes:</strong> <code>/listings/</code>, <code>/community/{subdivision}/</code>, <code>/listing/{slug}-{mlsid}</code></p>';
        echo '<p>After activating or changing routes, visit <em>Settings → Permalinks</em> once to refresh rewrite rules.</p>';

        echo '<form method="post" action="options.php">';
        settings_fields('flexiwrap');
        do_settings_sections('flexiwrap');
        submit_button();
        echo '</form></div>';
    }
}
