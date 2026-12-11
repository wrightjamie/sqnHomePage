<?php

use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../api/utils.php';
require_once __DIR__ . '/../../api/awards_helpers.php';
require_once __DIR__ . '/../../api/squadron_helpers.php';

class SquadronSlidesTest extends TestCase {
    public function testMapLocationCategoryAndPayloadValidation(): void {
        $this->assertSame('Squadron', normalizeMapLocationCategory('squadron'));
        $this->assertSame('RAF Station', normalizeMapLocationCategory('RAF Station'));
        $this->assertSame('Training Centre', normalizeMapLocationCategory('training centre'));
        $this->assertSame('Other', normalizeMapLocationCategory('Custom Spot'));

        $missingName = sanitizeMapLocationPayload(['latitude' => 53.8, 'longitude' => -2.9]);
        $this->assertFalse($missingName['ok']);

        $badCoords = sanitizeMapLocationPayload(['name' => 'Test', 'latitude' => 95, 'longitude' => -2.9]);
        $this->assertFalse($badCoords['ok']);

        $valid = sanitizeMapLocationPayload([
            'name' => '2459 Sqn',
            'short_label' => '2459',
            'category' => 'Squadron',
            'latitude' => 53.8451234,
            'longitude' => -2.9901234,
            'is_home' => '1',
            'description' => '<h2>Info</h2><p><strong>Mon</strong><script>alert(1)</script></p><ul><li>Item 1</li></ul>'
        ]);
        $this->assertTrue($valid['ok']);
        $this->assertSame(53.845123, $valid['payload']['latitude']);
        $this->assertSame(1, $valid['payload']['is_home']);
        $this->assertStringContainsString('<h2>Info</h2>', $valid['payload']['description']);
        $this->assertStringNotContainsString('<script>', $valid['payload']['description']);
    }

    public function testBuildMapSlideContentNormalizesBoundsAndCentre(): void {
        $content = buildMapSlideContent([
            'title' => 'Local Squadrons',
            'locationIds' => [1, '2', 2, 0, -3],
            'centre' => ['lat' => 53.8, 'lng' => -2.9],
            'zoom' => 11,
            'bounds' => ['north' => 54.0, 'south' => 53.5, 'east' => -2.5, 'west' => -3.2],
            'autoFit' => false,
            'showLabels' => true,
            'showFeaturedCard' => false
        ]);

        $this->assertSame('Local Squadrons', $content['title']);
        $this->assertSame([1, 2], $content['locationIds']);
        $this->assertSame(11, $content['zoom']);
        $this->assertSame(['north' => 54.0, 'south' => 53.5, 'east' => -2.5, 'west' => -3.2], $content['bounds']);
        $this->assertFalse($content['autoFit']);
        $this->assertTrue($content['showLabels']);
        $this->assertFalse($content['showFeaturedCard']);
    }

    public function testOrgChartTiersSanitizationAndSlideContent(): void {
        $tiers = sanitizeOrgChartTiers([
            [
                'title' => 'Command',
                'accent' => 'GOLD',
                'members' => [
                    ['rank' => 'Sqn Ldr', 'name' => 'J. Doe', 'role' => 'OC', 'group' => '', 'photoUrl' => 'uploads/oc.jpg'],
                    ['rank' => 'Cdt', 'name' => '', 'role' => ''] // skipped empty
                ]
            ],
            [
                'title' => 'Staff',
                'accent' => 'invalid-color',
                'members' => [
                    ['rank' => 'CI', 'name' => 'A. Smith', 'role' => 'Adjutant']
                ]
            ]
        ]);

        $this->assertCount(2, $tiers);
        $this->assertSame('gold', $tiers[0]['accent']);
        $this->assertCount(1, $tiers[0]['members']);
        $this->assertSame('deep-blue', $tiers[1]['accent']);

        $slide = buildOrgChartSlideContent(['orgChartId' => '5', 'title' => 'Staff Structure']);
        $this->assertSame(5, $slide['orgChartId']);
        $this->assertSame('Staff Structure', $slide['title']);
    }

    public function testFlightAndMemberSanitizationEnforcesPersecAndPositions(): void {
        $badFlight = sanitizeFlightPayload(['name' => '']);
        $this->assertFalse($badFlight['ok']);

        $validFlight = sanitizeFlightPayload([
            'name' => 'Tornado',
            'position' => 'LEFT',
            'accent_color' => 'light-blue',
            'sort_order' => 2
        ]);
        $this->assertTrue($validFlight['ok']);
        $this->assertSame('left', $validFlight['payload']['position']);
        $this->assertSame('light-blue', $validFlight['payload']['accent_color']);

        $invalidPos = sanitizeFlightPayload(['name' => 'Reserve', 'position' => 'center']);
        $this->assertTrue($invalidPos['ok']);
        $this->assertSame('left', $invalidPos['payload']['position']);

        $member = sanitizeFlightMemberPayload([
            'flight_id' => 2,
            'member_type' => 'nco',
            'rank' => 'fsgt',
            'display_name' => 'Taylor, Emily (FS)',
            'role_label' => 'Flight Sgt'
        ]);
        $this->assertTrue($member['ok']);
        $this->assertSame('FS', $member['payload']['rank']);
        $this->assertSame('E. Taylor', $member['payload']['display_name']);

        $slide = buildFlightsSlideContent(['title' => 'Flights', 'layout' => 'per_flight', 'showCounts' => false]);
        $this->assertSame('per_flight', $slide['layout']);
        $this->assertFalse($slide['showCounts']);
    }
}
