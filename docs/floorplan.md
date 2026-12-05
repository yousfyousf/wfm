# Floorplan-Style Program Operation Documentation

## 1. Program Structure (Floorplan View)

```
+-------------------+       +-------------------+
|   User Dashboard  |<----->|   Activity Log    |
+-------------------+       +-------------------+
        |                           |
        v                           v
+-------------------+       +-------------------+
|   User Management |<----->|   File Operations |
+-------------------+       +-------------------+
        |                           |
        v                           v
+-------------------+       +-------------------+
|   Sync Service    |<----->|   Local Storage   |
+-------------------+       +-------------------+
```

## 2. Core Operations (Step-by-Step)

### 2.1 User Management
1. **Add User**: Click "Add User" button → fill form → system auto-generates userKey
2. **Ban User**: Click "حظر المستخدم" button → confirms ban → userKey marked as banned in UI
3. **Unban User**: Click "إلغاء الحظر" button → confirms unban → userKey marked as active
4. **Whitelist Toggle**: Toggle "مستخدم محفوظ" to restrict/allow access to specific features

### 2.2 File Operations
1. **Pull User Workspace**: Click "استبدال بياناتي ببيانات هذا المستخدم" → confirms pull → workspace data synced
2. **Export User Data**: Click "تصدير كافة بيانات جميع اليوزرات دفعة واحدة" → generates Excel file
3. **Delete User Workspace**: Confirm deletion dialog → system removes user data from server

### 2.3 Sync Operations
1. **Local to Cloud**: Click "إعادة الإرسال" button → system uploads local logs → shows sync status
2. **Conflict Resolution**: System automatically resolves conflicts during sync
3. **Audit Trail**: All operations logged with timestamp and userKey

## 3. UI Components (Glassy/Clean Design)

### 2.1 Dashboard Header
- Version display: `v{CURRENT_APP_VERSION} ({buildCount})` - shows current version and build count
- User profile: `@moza.flutter` with AI ON toggle
- Navigation: Home, Users, Activities, Settings

### 2.2 User Card
- Card design: Glassy with `backdrop-blur-md` and `border-white/10`
- User status: Shows online/offline status with color indicators
- Action buttons: Ban/Unban with red/green styling

### 2.3 Activity Log
- Card design: Clean with pastel colors and minimalistic borders
- Event cards: Show user actions with timestamps
- Filter options: All, Create, Update, Delete, Export

## 4. SemVer Sorting Rules

1. **Version Format**: `major.minor.patch[.build]`
2. **Sorting Order**: 
   - Major version (1 > 0)
   - Minor version (2 > 1)
   - Patch version (3 > 2)
   - Build number (4 > 3)
3. **Comparison Logic**: 
   ```ts
   compareVersions('1.3.4', '1.3.3') // returns 1 (newer)
   compareVersions('2.0.0', '1.9.9')  // returns 1 (newer)
   ```

## 5. Silent Sync Implementation

- **No Toasts/Alerts**: Regular operations show status in status banner
- **Audit Log Separation**: All operations logged to separate audit log
- **Background Sync**: Sync operations run in background without UI blocking
- **Offline Support**: Local storage maintains state during network outages

## 6. Error Handling

1. **Network Errors**: Show status banner with retry option
2. **Permission Errors**: Show specific error messages with action buttons
3. **Validation Errors**: Show inline validation messages near input fields
4. **Sync Conflicts**: Show conflict resolution dialog with options

