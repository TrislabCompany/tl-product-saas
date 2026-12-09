# Chat data model

The sample module: team chat with channels, direct messages, threads, reactions and attachments. Field names are the shared ones in `docs/field-names.md` of tl-framework. The code keeps `CreatedAtUtc` and `UpdatedAtUtc` for the shared `CreatedOnUtc` and `LastModifiedOnUtc`. Every record belongs to one tenant. User ids are links to a user of the tenant.

## Entities

### ChatChannel

A place where people talk: a direct message between two people, a group message, or a named channel.

| Field | Kind | Meaning | Required |
| --- | --- | --- | --- |
| `Type` | choice | Direct message, Group message or Channel | yes |
| `Name` | text | The channel's name; empty for a direct message | no |
| `Slug` | text | The channel's name in a web address | no |
| `Description` | text | What the channel is for | no |
| `IsPrivate` | yes/no | Whether only members can see it | yes |
| `DirectKey` | text | A key that is the same for the two people of a direct message, so a pair has one | no |
| `CreatedByUserId` | link | The user who created it | yes |
| `CreatedOnUtc`, `LastModifiedOnUtc` | date and time | When it was created and last changed | yes, no |
| `LastMessageAtUtc` | date and time | When the last message was posted | no |
| `IsDeleted`, `DeletedOnUtc`, `DeletedBy` | yes/no, date and time, link | Soft delete: an archived channel an admin can restore | yes, no, no |

### ChannelMember

A user's membership of a channel.

| Field | Kind | Meaning | Required |
| --- | --- | --- | --- |
| `ChannelId` | link | The channel | yes |
| `UserId` | link | The member | yes |
| `Role` | choice | Member or Admin | yes |
| `JoinedAtUtc` | date and time | When the user joined | yes |
| `LastReadMessageId` | link | The last message the user has read | no |

### Message

A message in a channel, or a reply in a thread.

| Field | Kind | Meaning | Required |
| --- | --- | --- | --- |
| `ChannelId` | link | The channel it is in | yes |
| `AuthorUserId` | link | Who wrote it | yes |
| `Body` | text | The text | no |
| `ParentMessageId` | link | The message it replies to; empty for a top-level message | no |
| `ReplyCount` | number | How many replies it has | yes |
| `CreatedOnUtc` | date and time | When it was posted | yes |
| `EditedAtUtc`, `DeletedAtUtc` | date and time | When it was edited and when it was deleted | no, no |
| `IsPinned` | yes/no | Whether it is pinned in the channel | yes |
| `PinnedByUserId`, `PinnedAtUtc` | link, date and time | Who pinned it and when | no, no |

### MessageAttachment

A file attached to a message.

| Field | Kind | Meaning | Required |
| --- | --- | --- | --- |
| `MessageId` | link | The message | yes |
| `FileAssetId` | link | The uploaded file | no |
| `Url` | text | Link to the file | yes |
| `ContentType` | text | The kind of file | yes |
| `OriginalFileName` | text | The file's name when it was uploaded | yes |
| `SizeBytes` | number | The file's size in bytes | yes |

### MessageMention

A user mentioned in a message.

| Field | Kind | Meaning | Required |
| --- | --- | --- | --- |
| `MessageId` | link | The message | yes |
| `MentionedUserId` | link | The user mentioned | yes |
| `StartIndex`, `Length` | number | Where the mention starts in the text and how long it is | yes, yes |

### MessageReaction

An emoji a user put on a message.

| Field | Kind | Meaning | Required |
| --- | --- | --- | --- |
| `MessageId` | link | The message | yes |
| `UserId` | link | The user who reacted | yes |
| `Emoji` | text | The emoji | yes |
| `CreatedOnUtc` | date and time | When they reacted | yes |

## Demo data

The demo seed of the migrator (`DemoSeeder`) gives each demo tenant the channels `general`, `engineering` and `random`, with members and a few messages from demo users, and a direct message between two of them. A tenant that already has channels is left as it is.
